# 交付与合并记录

> 规则：每个功能从最新 `master` 新建 `fix/*` 分支；完成后依次合入 `develop` → `master` 并推送。每次合并后都要重跑质量门禁并检查对认证、知识库、编辑器、AI、分享和管理端等其他功能的影响。

## 2026-12-16 · `fix/quality-gates`

- 基线提交：`1a1dee2`
- 功能范围：恢复 lint、typecheck、test、build 质量门禁；增加环境变量启动校验、CI 和 PR 模板；清理未使用 hooks 和调试代码；修复 sitemap 在数据库不可用时阻断构建的问题。
- 主要变更：
  - 修复 `scripts/migrate-core.test.ts` 的 repository/message mock，补齐类型。
  - 修复 ESLint 错误和警告，移除未使用 hooks、无效 effect setState、`any`/`require`、调试日志和占位数据。
  - 新增 `src/lib/env.ts` 与 `src/lib/env.test.ts`，校验服务端/客户端变量并在生产环境拒绝弱密钥占位值。
  - 新增 `.github/workflows/ci.yml`（一次性 PostgreSQL 16、frozen lockfile、db/lint/typecheck/test/build）和 `.github/pull_request_template.md`。
  - 新增 `docs/refactor/baseline.md`、`docs/refactor/quality-gates.md`。
  - 修复 `app/sitemap.ts`：数据库失败时降级保留静态公开路由，不阻断生产构建。
  - 将 `tsconfig` 增量缓存移出仓库根目录。
- 本地验证结果（功能分支）：
  - `pnpm lint`：通过（退出码 0）
  - `pnpm typecheck`：通过（退出码 0）
  - `pnpm test`：通过，14 个测试文件、73 个测试全部通过
  - `pnpm db:validate`：通过
  - `pnpm build`：通过，28/28 页面生成完成
  - `git diff --check`：通过
- 提交与合并：
  - 功能提交：`b8c8695`（`fix: restore quality gates`）
  - 合入 `develop`：`abdafd0`（`merge: restore quality gates into develop`）
  - 合入 `master`：`e0d538f`（`merge: restore quality gates into master`）
- 合并后验证：
  - `develop`：重新执行 `lint`、`typecheck`、`test`、`db:validate`、`build`，全部通过；73 个测试全部通过，28/28 页面生成完成。
  - `master`：重新执行同一组门禁，全部通过；`git diff --exit-code develop master` 无差异。
- 跨功能影响检查：
  - 认证：`src/lib/http.test.ts` 4/4 通过，`src/server/auth/session-service.test.ts` 5/5 通过，过期会话仍会跳转登录页。
  - 编辑器、知识库、公开分享：相关页面参与 `pnpm build` 且全部生成成功；被删除的 hooks 无残留引用。
  - AI：`src/lib/ai/*`、`src/components/layout/AIChat/message.test.ts`、`src/lib/chat-mission-cache.test.ts` 均通过。
  - 管理端/性能：现有路由保持可构建；本功能未引入新的管理端权限变更。
  - 仍存在旧探索脚本或旧页面中的 `console.log`，已纳入后续“清理占位/调试代码”功能范围，不影响本轮质量门禁通过。
- GitHub Actions：工作流已推送；当前环境没有 `gh` CLI，尚未确认首次远端流水线运行结果，因此 OpenSpec 1.6 保持未勾选。GitHub Actions 页面确认成功后再补勾选。
- 远端分支已核对：
  - `github/develop` → `abdafd0`
  - `github/master` → `e0d538f`
  - `github/fix/quality-gates` → `b8c8695`
- 回滚说明：本功能不包含数据库结构迁移；回滚时撤销功能提交或回滚对应的 `develop`/`master` 合并提交，随后重跑同一组质量命令。
- 文档同步说明：本文件后续的文档同步提交只更新本日志，不改变可执行代码。
