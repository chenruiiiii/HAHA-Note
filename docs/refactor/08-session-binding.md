# 08 · 认证会话绑定与活跃状态

> 完成日期：2026-12-18
> OpenSpec：2.5（部分完成；待 3.6 密码重置接入后完整验收）
> 状态：已合入 `develop` 与 `master`

## 1. 目标与范围

本功能补齐 OpenSpec 2.5 的会话绑定、实时失效校验与活跃时间记录，解决“JWT 仍然有效但 Session 已撤销/过期/用户已禁用时请求仍被放行”的问题。

本次完成：

- access token 与 refresh token 均强制携带 `sessionId`，拒绝缺少 `sessionId` 的旧格式 token；
- Prisma 模式下所有受保护请求实时校验 Session 归属、撤销状态、过期时间和 User 启用状态；
- `Session.lastSeenAt` 初始化与 5 分钟节流更新；
- 登录、刷新、代理补发均使用同一 Session 身份；
- `resolveCurrentUserFromToken`、`requireUser`、`requireAdmin` 统一使用实时 Session 校验，角色以数据库为准；
- `proxy.ts` 在 access token 失效但 refresh Session 仍活跃时仅补发 access token，并同时写入下游请求与响应 Cookie；
- Session 不存在、已撤销、已过期、用户已禁用或校验异常时失败关闭，清理认证 Cookie 并跳转登录。

明确不在本次范围：

- 密码重置接口与页面（OpenSpec 3.6）；`revokeAllUserSessions` 已实现并有单测，但尚未接入业务入口；
- 登录设备列表与撤销设备 API / 页面（OpenSpec 3.7 / 3.8）；
- 登录/注册/找回密码限流（OpenSpec 2.8 / 3.x）；
- 非 Prisma 兼容模式下的数据库 Session 撤销能力。

## 2. 会话绑定与令牌格式

- `src/lib/auth-token.ts` 的 `AuthUserPayload` 将 `sessionId` 定义为必填字段；`isTokenPayload` 对 access / refresh token 都要求非空字符串，旧版不含 `sessionId` 的 token 直接校验失败。
- Prisma 登录成功时先创建 `Session`，再将数据库返回的 `sessionId` 写入 access / refresh token（`app/api/login/route.ts`、`src/server/auth/auth-service.ts`）。
- refresh token 轮换时复用原 Session 行并保持 `sessionId` 不变，只替换 `refreshTokenHash` 与过期时间（`rotateAuthSession`）。
- 登出通过 refresh token hash 找到并撤销对应 Session（`revokeAuthSession`）。
- 旧兼容后端的登录/刷新路径也会生成并携带 `sessionId`，但该模式不查询数据库，仍为无状态 JWT 校验；生产环境应使用 `DATA_BACKEND=prisma`。

## 3. 实时 Session 校验与活跃时间

- Schema 新增 `Session.lastSeenAt DateTime?`（`prisma/schema.prisma`），并新增迁移 `prisma/migrations/20261218090000_add_session_last_seen_at/migration.sql`；字段可空，属于向后兼容的增量变更。
- `createAuthSession` 创建 Session 时写入 `lastSeenAt = now`；`rotateAuthSession` 在超过节流窗口时更新。
- 新增 `validateAccessSession(userId, sessionId)`（`src/server/auth/session-service.ts`）：
  - 要求 `userId`、`sessionId` 非空；
  - 查询 Session 并关联 User；
  - 校验 Session 属于当前 `userId`、`revokedAt === null`、`expiresAt > now`、`user.enabled === true`；
  - 返回数据库中最新的 `username`、`role`、`nickname`，避免 JWT 中的旧角色继续生效；
  - 活跃时间更新采用 `updateMany` 条件写入，只在 `lastSeenAt` 为空或早于 5 分钟前时更新；更新失败只记录错误，不阻断已通过安全校验的请求。
- `findAuthSessionByRefreshToken` 通过 refresh token hash 查找 Session，并同样校验撤销、过期与用户启用状态，返回 `{ user, sessionId }`。
- 新增 `revokeAllUserSessions(userId)`，批量撤销用户全部未撤销 Session，为后续密码重置与“退出所有设备”预留；当前没有业务调用方。
- `resolveCurrentUserFromToken`、`requireUser`、`requireAdmin` 统一复用实时校验：
  - Prisma 模式：缺少/伪造/失效 Session 返回未认证，角色以数据库为准；
  - 非 Prisma 兼容模式：保持原有 JWT claims 行为，避免影响旧后端。
- 新增共享类型 `src/server/auth/session-user.ts`，避免 DAL 与 Session 服务出现重复用户结构。

## 4. Proxy 校验与最小化补发

`proxy.ts` 在 CSRF 校验之后、业务路由之前执行鉴权：

1. 验证 access token 签名、类型、有效期与 `sessionId`；
2. Prisma 模式调用 `validateAccessSession`；有效则放行；
3. access token 过期或 Session 失效时，读取 refresh token Cookie 并调用 `findAuthSessionByRefreshToken`；
4. refresh Session 仍活跃时，仅用数据库用户与同一 `sessionId` 补发 access token，**不轮换 refresh token**，避免与 `/api/auth/refresh` 并发时造成 refresh token 互相覆盖；
5. 补发结果通过 `NextResponse.next({ request: { headers } })` 写入下游请求 Cookie，同时通过响应 `Set-Cookie` 回写浏览器；
6. 无法恢复时跳转登录页（保留 `redirect` 参数）并清理 access / refresh Cookie；
7. Session 校验抛出异常时按失败关闭处理：记录日志、不放行、跳转登录。

对应测试位于 `src/server/http/proxy.test.ts`，覆盖有效 Session 放行、失效 Session 清理跳转、活跃 refresh Session 补发并透传下游、数据库异常失败关闭以及非 Prisma 模式保持原逻辑。

## 5. 测试覆盖与质量门禁

本功能新增或扩展以下测试文件：

- `src/lib/auth-token.test.ts`：access / refresh token 携带 `sessionId`、类型错配拒绝、缺少 `sessionId` 的旧 token 拒绝；
- `src/server/auth/session-service.test.ts`：首次活跃记录、5 分钟节流与边界、Session 创建与轮换、refresh Session 活跃校验、跨用户 Session 拒绝、活跃时间写入失败不阻断请求、撤销单会话与撤销用户全部会话；
- `src/server/auth/current-user.test.ts`：Prisma 模式使用实时 Session 与数据库角色、无 `sessionId`/失效 Session 返回空、兼容模式保持 JWT claims；
- `src/server/dal/require-user.test.ts` 与 `src/server/dal/require-admin.test.ts`：撤销、过期、禁用或缺失 Session 时拒绝，管理员角色来自实时用户；
- `src/server/http/proxy.test.ts`：CSRF 流程保持正常，并补充 Session 校验与补发回归。

质量门禁结果：

- `pnpm lint`：通过；
- `pnpm typecheck`：通过；
- `pnpm test`：通过，23 个测试文件、173 个用例全部通过；
- `pnpm db:validate`：通过；
- `pnpm exec openspec validate productize-haha-note --strict`：通过；
- `pnpm build`：通过，28/28 页面生成完成；
- `git diff --check`：通过。

在 `develop` 与 `master` 合并后均重新执行同一组门禁，结果一致。

## 6. OpenSpec 2.5 验收对照

- [x] access token 与 refresh token 强制携带 `sessionId`，旧格式 token 被拒绝；
- [x] Prisma 模式下受保护请求实时校验 Session 未撤销、未过期且 User 已启用；
- [x] `lastSeenAt` 最多每 5 分钟更新一次，且活跃时间写入失败不影响正常请求；
- [x] Session 撤销、过期、用户禁用场景在下一次请求即失败；
- [ ] 密码重置后旧 token 失效：当前项目尚无 `/api/auth/reset-password` 路由（OpenSpec 3.6），因此 2.5 保持未勾选，待 3.6 实现并调用 `revokeAllUserSessions` 后完成最终验收。

## 7. 部署与演进约束

- 部署顺序：先执行 `pnpm prisma migrate deploy`，再发布应用代码；新增 `last_seen_at` 为可空列，对旧代码无破坏性。
- token 格式升级会使缺少 `sessionId` 的旧 Cookie 失效，首次发布后用户需要重新登录一次，应在上线窗口说明中提前告知。
- 只有 `DATA_BACKEND=prisma` 才会执行数据库 Session 校验；若使用旧兼容后端，JWT 撤销不会立即生效，不能把本功能当作非 Prisma 模式的会话撤销方案。
- `proxy.ts` 会在受保护请求上查询 Session，需保证数据库连接池稳定并保留 `Session.id` 主键与 `(userId, expiresAt)` 索引；`lastSeenAt` 已做写入节流，避免每个请求都写库。
- 后续实现密码重置（3.6）时，应在更新 `passwordHash` 成功后调用 `revokeAllUserSessions(userId)`，并补充“重置密码后旧 access/refresh token 均在下一次请求失效”的集成测试。
- 后续设备管理（3.7 / 3.8）可直接复用 `lastSeenAt`、`userAgent`、`ipHash` 与 `revokedAt`；设备列表必须按当前登录用户过滤，并明确标记当前 `sessionId`。

## 8. 回滚说明

本功能包含可空列迁移，回滚应用代码时无需立即删除 `last_seen_at` 列。如需回滚，撤销 `fix/session-binding` 的功能提交或对应的 `develop` / `master` 合并提交，随后重跑完整质量门禁。

回滚后 Session 撤销、用户禁用与过期校验不再在下一次请求生效，旧格式 token 也会重新被接受；生产环境不应把长期回滚作为安全方案。若排障后仍需临时关闭实时校验，应保留数据库迁移与撤销逻辑，优先定位数据库连接或代理 Cookie 传递问题。
