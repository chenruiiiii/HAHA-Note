# 07 · 同源与 CSRF 安全基线

> 状态：已完成（`fix/csrf-same-origin`，2026-12-18）
> OpenSpec：`productize-haha-note` / 任务 2.6
> 范围：Cookie 认证场景下所有非安全 HTTP 方法（`POST` / `PUT` / `PATCH` / `DELETE` 等）的统一同源与 CSRF 防护
> 设计参考：`better-auth/better-auth` 的 Cookie 会话安全思路；OWASP CSRF Prevention Cheat Sheet 的 Origin 校验与双提交 Cookie 原则；Next.js `proxy` 的统一拦截位置。

## 1. 目标与范围

浏览器会自动携带 Cookie，仅凭 Cookie 无法区分站内写请求与第三方站点诱导的写请求。本功能在业务路由执行前建立统一防线：

- 校验请求 `Origin`、`Host` 和协议，拒绝跨站来源；
- 使用可读 Cookie + 自定义请求头的双提交令牌，拒绝缺少请求头或令牌不匹配的写请求；
- 为客户端统一封装注入 CSRF 请求头，避免各页面重复实现；
- 登录成功后轮换令牌，登出时清理令牌，缺失或格式非法时自动补发；
- 拒绝响应不缓存，且不向客户端暴露具体校验失败原因。

本功能只覆盖 OpenSpec 2.6。以下事项保持独立任务，不在本轮范围：

- 2.5：access/refresh token 的 `sessionId` 绑定及 Session 实时撤销校验；
- 2.7：统一领域错误码与 request id；
- 2.8：PostgreSQL 固定窗口限流；
- 5.2 / 5.3：`POST /api/performance` 的业务层鉴权、遥测字段契约校验和限流；
- 全局 Zod 输入校验、安全响应头与 XSS 防护；
- 外部 webhook 签名。当前仓库尚无 webhook；未来接入时必须在 `proxy` 中为明确路径提供独立签名校验，不能放开 Cookie 认证的 CSRF 检查。

## 2. 服务端校验规则

统一入口位于 `src/server/http/csrf.ts`，由根目录 `proxy.ts` 在鉴权与业务路由之前调用。

### 2.1 跳过安全方法

`GET`、`HEAD`、`OPTIONS` 视为安全方法，直接放行；其余方法全部按写请求校验。

### 2.2 同源校验

1. `Origin` 必须存在，且为合法的 `http:` 或 `https:` 来源；
2. 预期 Host 的读取顺序为 `x-forwarded-host`（首个值）→ `host`（首个值）→ 请求 URL 的 host；
3. `Origin` 的 host 必须与预期 Host 大小写不敏感地一致；
4. 预期协议优先取 `x-forwarded-proto` 的首个值，否则取请求 URL 的协议；`Origin` 协议必须一致，防止 HTTPS 页面被降级为 HTTP；
5. 任一条件不满足均返回 `origin_mismatch` 并拒绝请求。

### 2.3 双提交令牌校验

- Cookie 名：`ha_note_csrf_token`；
- 请求头名：`x-csrf-token`；
- 两者必须同时存在，且使用常量时间比较确认完全一致；
- 比较失败的具体原因（`missing_csrf_cookie`、`missing_csrf_header`、`csrf_mismatch` 等）只在服务端函数内部返回，不返回给客户端。

### 2.4 拒绝响应

校验失败时由 `proxy.ts` 直接返回：

- HTTP 状态：`403`；
- 响应体：`{"code":403,"data":null,"message":"请求校验失败，请刷新页面后重试"}`；
- 响应头：`Cache-Control: private, no-store`、`Pragma: no-cache`；
- 同时调用 `ensureCsrfCookie`，在 Cookie 缺失或格式非法时补发令牌，便于用户刷新后重试。

## 3. 令牌签发与生命周期

- `generateCsrfToken()` 使用 32 字节随机数生成 64 位小写十六进制令牌；
- Cookie 属性：`HttpOnly=false`（前端需要读取并写入请求头）、`SameSite=Lax`、生产环境 `Secure`、`Path=/`、`Max-Age=30 天`；
- 页面或安全请求发现 Cookie 缺失/格式非法时，由 `ensureCsrfCookie` 签发新令牌；已有合法 Cookie 时保持不变，避免并发请求出现令牌失配；
- 登录成功（Prisma 与旧后端两条路径）调用 `rotateCsrfCookie` 轮换令牌；
- 登出调用 `clearCsrfCookie`，以 `Max-Age=0` 清理令牌。

## 4. 客户端接入覆盖

| 调用路径 | 接入方式 | 覆盖内容 |
| --- | --- | --- |
| axios 实例（`src/lib/http.ts`） | 请求拦截器调用 `getCsrfHeaderRecord` | 登录、登出、知识库、文档、收藏、AI 会话等所有通过 `http` 实例发出的写请求 |
| `fetchWithAuth` | `withCsrfForRequest` 预处理 `input` 与 `init` | 解析 `Request` 对象的 method/headers/body，保留 401 刷新后重试所需的 CSRF 头 |
| `refreshAuthSession` | POST `/api/auth/refresh` 显式携带 CSRF 头 | 会话刷新本身也属于非安全请求 |
| RTK Query | `fetchBaseQuery({ fetchFn: fetchWithAuth })` | 知识库创建、浏览/编辑事件上报等 |
| AI 流式与附件 | `fetchWithAuth` / axios | 对话流传输、聊天附件解析 |
| 编辑器离页保存 | `withCsrfFetchInit` 包裹原生 `fetch` | `/api/docs-detail/:id` 与 `/api/docs-summary/:id` 的 `keepalive` 保存 |
| 性能上报 | `withCsrfFetchInit` + `keepalive` fetch | 替换无法携带自定义头的 `navigator.sendBeacon` |

`withCsrfForRequest` 在没有 CSRF Cookie 时保持请求原样，交由服务端统一返回 403；不会在前端伪造或吞掉安全错误。

## 5. 验证与测试覆盖

新增或扩展 4 个测试文件，共补充 42 个用例：

- `src/server/http/csrf.test.ts`（17）：令牌随机性、安全方法放行、同源与转发头、缺失/非法 Origin、跨站、协议降级、缺失 Cookie/请求头、令牌不匹配、PUT/PATCH、Cookie 属性、已有合法 Cookie 保持、非法 Cookie 轮换、登录轮换、登出清理；
- `src/lib/csrf.test.ts`（16）：方法判断、Cookie 解析、请求头生成、`init` 合并、`Request` 对象保留 method/body/headers；
- `src/server/http/proxy.test.ts`（7）：代理层 403 拦截、缓存头、同源放行、Cookie 首次签发与保持、既有登录鉴权流程不受影响；
- `src/lib/http.test.ts`（新增 2 个，合计 6）：写请求附加 CSRF 头、安全请求不附加，并验证 401 刷新重试携带同一令牌。

功能分支质量门禁结果：

- `pnpm lint`：通过；
- `pnpm typecheck`：通过；
- `pnpm test`：21 个测试文件、140 个用例全部通过；
- `pnpm db:validate`：通过；
- `pnpm build`：通过，28/28 页面生成完成；
- `git diff --check`：通过。

OpenSpec 2.6 的验收场景逐项对应：

- [x] 跨站、缺失 Origin、缺少 CSRF 请求头或不匹配令牌的写请求在业务逻辑前被 403 拒绝；
- [x] 受信任的同源写请求通过 CSRF 校验后进入原有鉴权与业务逻辑；
- [x] 设置 `x-forwarded-host` / `x-forwarded-proto` 的反向代理部署场景可正确校验；
- [x] 登录轮换、登出清理、Cookie 缺失补发与并发请求保持均有单测覆盖。

## 6. 部署与演进约束

- 反向代理必须覆盖而不是透传客户端伪造的 `Host`、`X-Forwarded-Host`、`X-Forwarded-Proto`；这些请求头属于信任边界；
- 当前方案面向前后端同源部署。若未来拆分独立 API Origin，需要显式维护允许来源、CORS 白名单和 Cookie 策略，不能直接放宽 Origin 校验；
- CSRF 双提交令牌不能替代 XSS 防护、CSP、登录限流或会话撤销；这些能力按 OpenSpec 2.5 / 2.8 / 2.10 等任务继续补齐；
- `POST /api/performance` 当前只受到全局 CSRF 保护，业务层用户鉴权与遥测契约校验仍由 5.2 / 5.3 跟进；
- Playwright 主旅程落地后，应补充“跨站写请求被拒”和“真实浏览器同源写请求成功”的端到端回归。

## 7. 回滚说明

本功能不涉及数据库迁移。需要回滚时撤销 `fix/csrf-same-origin` 的功能提交或对应 `develop` / `master` 合并提交，随后重跑完整质量门禁。回滚会使所有 Cookie 认证写请求失去全局 CSRF 防护；生产环境不能将该回滚当作长期方案，若仅需临时排障，应优先定位代理头或客户端令牌注入问题，而不是永久关闭校验。
