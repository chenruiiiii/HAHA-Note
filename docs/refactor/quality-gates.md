# 质量门禁与交付运行手册

> 分支：`fix/quality-gates`
> 更新日期：2026-12-16
> 范围：本地质量命令、CI、环境变量校验、数据库迁移与回滚入口

## 1. 本地质量门禁

环境要求：

- Node.js 22（CI 使用 Node.js 22）
- pnpm 10.18.3（由根目录 `package.json` 的 `packageManager` 固定）
- PostgreSQL 16（运行迁移或构建前如需数据库，可使用本地服务或 disposable 实例）

在仓库根目录按以下顺序执行：

```powershell
pnpm install --frozen-lockfile
pnpm db:validate
pnpm db:deploy
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

各命令职责：

| 命令 | 作用 |
| --- | --- |
| `pnpm db:validate` | 校验 `prisma/schema.prisma` 结构和迁移配置 |
| `pnpm db:deploy` | 使用 `prisma migrate deploy` 应用已提交迁移 |
| `pnpm lint` | ESLint 检查，CI 中必须为 0 退出码 |
| `pnpm typecheck` | `tsc --noEmit`，禁止用大范围 `any` 或忽略规则绕过 |
| `pnpm test` | Vitest 单元测试 |
| `pnpm build` | Next.js 生产构建；sitemap 数据库异常不会阻断构建 |

`tsconfig` 的增量缓存已写入 `node_modules/.cache/tsconfig.tsbuildinfo`，避免在仓库根目录产生未跟踪缓存或权限问题。

## 2. 环境变量与启动校验

`src/lib/env.ts` 将服务端变量与 `NEXT_PUBLIC_*` 客户端变量分开解析，并由 `instrumentation.ts` 在 Node.js 运行时启动/构建阶段调用 `validateServerEnv()`。

最低运行组合：

- `DATA_BACKEND=prisma` 时必须提供 `DATABASE_URL`；
- 使用旧 MongoDB 后端时必须提供 `MONGODB_URI`、`APP_MONGODB_MONGODB_URI` 或 `MONGODB_URL` 之一；
- 生产环境：`AUTH_TOKEN_SECRET` 至少 32 个字符，`PASSWORD_PEPPER` 至少 16 个字符，且不得使用开发占位值；
- 配置 `AI_PROVIDER_BASE_URL` 时，必须提供 `AI_PROVIDER_API_KEY` 或兼容回退 `DEEPSEEK_API_KEY`；
- `NEXT_PUBLIC_RUM_SAMPLE_RATE` 必须是 0 到 1 之间的数值。

校验错误只输出变量路径和原因，不输出变量值。实际密钥、连接串和生产地址只能放在部署平台的 Secret/环境变量中，不得写入仓库。

`.env.example` 已列出本地与生产需要关注的变量名和安全占位说明。

## 3. CI 触发条件与阶段

工作流：`.github/workflows/ci.yml`

触发条件：

- push 到 `master`
- push 到 `develop`
- 任意 pull request

执行步骤：

1. checkout 代码
2. 使用 pnpm 10.18.3 和 Node.js 22，执行 `pnpm install --frozen-lockfile`
3. 启动一次性 PostgreSQL 16 service
4. `pnpm db:validate`
5. `pnpm db:deploy`
6. `pnpm lint`
7. `pnpm typecheck`
8. `pnpm test`
9. `pnpm build`

CI 中只使用一次性测试数据库和显式测试用占位密钥，不读取生产 Secret。任一阶段非零退出都会使流水线失败。PR 模板要求填写变更摘要、验证结果、影响范围、权限影响、迁移/回滚说明和 UI 截图。

## 4. 数据库迁移策略

- 生产和非交互环境使用 `pnpm db:deploy`（即 `prisma migrate deploy`），禁止在生产执行 `prisma migrate dev`。
- 迁移文件提交到 `prisma/migrations/`，并在 CI disposable PostgreSQL 上验证可应用。
- 新增必填字段采用“先可空 → 回填 → 兼容代码发布 → 后续迁移加约束”的兼容流程。
- 破坏性变更必须与兼容发布分离，并先做备份与可恢复验证。
- `prisma.config.ts` 优先使用 `MIGRATION_DATABASE_URL`，未提供时回退到 `DATABASE_URL` 和本地占位地址。生产部署应把迁移 URL 指向直连数据库地址，而不是连接池地址。

## 5. 回滚与排障入口

- 代码回滚：按部署平台回滚到上一个已验证版本，保留当前数据库兼容窗口。
- 数据库恢复：先暂停写入，使用迁移前备份恢复，再恢复应用流量；不要用交互式 `migrate dev` 反向修改生产库。
- 旧 MongoDB → PostgreSQL 切换回退：在 PostgreSQL 写入前保留迁移检查点，并按现有脚本 `pnpm rollback:reverse-sync` 与 `docs/refactor/04-cleanup-and-quality-gates.md` 的边界执行；执行前确认 `LEGACY_OWNER_ID` 和 `CUTOVER_TIMESTAMP` 已按要求配置。
- 构建/启动环境错误：查看启动日志中的变量路径和原因，修正部署平台环境变量后重新部署；不要打印真实密钥进行排障。
- 质量门禁失败：先在本地重跑失败命令，确认不是 `.next`、`node_modules/.cache` 或本机数据库权限问题后再提交。
- sitemap 在数据库不可用时返回已生成的静态公开路由，不把 SEO 派生数据故障扩大为构建故障；数据库恢复后重新构建即可补全动态路由。

## 6. 变更记录

- `docs/refactor/baseline.md`：改造前命令基线与失败明细。
- `docs/refactor/04-cleanup-and-quality-gates.md`：质量门禁与占位清理方案。
- 本文件：可复制执行的运行与验收手册。
- `docs/refactor/06-delivery-log.md`：每个功能分支的实现、验证和合并影响记录。
