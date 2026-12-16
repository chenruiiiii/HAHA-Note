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
- 本地验证结果：
  - `pnpm lint`：通过（退出码 0）
  - `pnpm typecheck`：通过（退出码 0）
  - `pnpm test`：通过，14 个测试文件、73 个测试全部通过
  - `pnpm db:validate`：通过
  - `pnpm build`：通过，28/28 页面生成完成
  - `git diff --check`：通过
- 远端流水线：推送到 `develop` 后确认 GitHub Actions 状态；首次远端成功运行前，OpenSpec 1.6 保持未勾选。
- 合并记录：
  - 合入 `develop`：待执行
  - 合入 `master`：待执行
- 合并后影响检查：待合并后补充，至少覆盖认证跳转、首页/知识库、编辑器保存、AI 写作、公开分享、性能上报和管理端入口。
- 回滚说明：本功能不包含数据库结构迁移；回滚时撤销功能提交或回滚合并提交，随后重跑同一组质量命令。
