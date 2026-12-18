# 04 · Demo 清理与工程质量门禁

> 目标：让仓库“clone 下来就能跑绿”，并且用户可见界面不再出现半成品/mock。  
> 参考：`ixartz/Next-js-Boilerplate`（CI / ESLint / Vitest / Playwright / Sentry 全链路）、`nextjs/saas-starter`、`cloudflare/security-audit-skill`、`addyosmani/web-quality-skills`。
>
> 最终优先级与安全决策以 `05-grilling-decisions.md` 为准。

## 1. 现状扫描结果

以下是 2026-12-16 对 `master` 的扫描结果（作为改造前基线）。

### 1.1 质量门禁

| 命令 | 结果 | 说明 |
|------|------|------|
| `pnpm test` | 失败 | 1 个测试文件失败，3/69 用例失败，均在 `scripts/migrate-core.test.ts` |
| `pnpm typecheck` | 失败 | `scripts/migrate-core.test.ts` 2 个 TS2741（mock 缺 `findFirst`、`upsert`） |
| `pnpm lint` | 失败 | 55 个问题（19 errors / 36 warnings） |
| CI | 无 | 无 `.github/workflows/` 目录 |

lint 重点问题文件：

- `src/hooks/layer/useSideBar.ts`：React Hooks 违规
- `src/lib/mongodb.ts`：`any` 与类型问题
- `src/scripts/seed-collections.ts`：`require()` 混用
- `src/utils/empty.tsx`：`prefer-const` / `any`
- `tailwind.config.js`：`require()` 与 ES Module 混用
- effect 内直接调用导致 setState 等问题

### 1.2 可见 mock / 占位

| 位置 | 现状 |
|------|------|
| `app/stroll-recommend/[id]/page.tsx` | 注释写明“该页数据为 mock，不依赖路由参数”，详情硬编码 |
| `src/components/layout/Stroll/data.ts` | 硬编码推荐文章 |
| `src/constants/config.ts/mock.ts` | `publicNoteMockMap` 等 mock 数据 |
| `src/components/common/HAUploadFileModal/index.tsx` | 文案“当前为前端占位封装，后续可直接接真实上传接口” |
| `src/components/common/HAEditor/components/EditorToolbar/index.tsx` | 上传确认后仅 toast “后续可直接接上传接口” |
| `src/components/layout/PersonalCenter/index.tsx` | 整页硬编码用户资料、关注/粉丝数、知识库列表；“关注”按钮无行为 |
| `app/login/components/other_login/index.tsx` | 微信/支付宝/Apple 图标为占位 |
| 登录页 | “忘记密码”是占位链接 |
| `src/components/layout/Explore`/`stroll-recommend` 相关 | 推荐流与知识库主线无关 |
| `src/components/layout/Subtotal/` | 定位不清，需确认是否为废弃页面 |
| `EditorHeader` 收藏 | `useState(false)` + `console.log('like')` 假收藏 |
| `EditorHeader` 评论 | `CommentOutlined` 按钮无功能 |
| `DocItem` | `console.log('编辑', _id)` |

### 1.3 其他明显问题

- `SideBar`：`'/ai-chat-home"'` 多余引号；`defaultSelectedKeys` 非受控
- `AIWritingHome`：未使用的 `isShowInput`
- `OuterHeader`：被注释掉的旧积分/旧版入口
- 无全局 `error.tsx` / `not-found.tsx`（仅 `app/repo-detail/loading.tsx`）
- 无 `.github/`（CI、PR 模板、CODEOWNERS 均无）

## 2. 清理策略

原则：**面试演示动线中出现的每个入口都必须是完整闭环，宁可砍掉也不要露出“后续接接口”。**

| 功能 | 处理方式 | 备注 |
|------|----------|------|
| 个人中心 | 先删除入口，后续用真实设置页替换（见 `03-feature-roadmap.md`） | 不保留硬编码页 |
| 逛逛/推荐（Stroll / ExploreArticle / stroll-recommend） | 从主导航移除；代码可先保留但不出现在 UI | 与知识库主线无关 |
| 上传文件占位 | 在真实上传实现前，隐藏“上传文件”按钮与弹窗 | 完成后替换为真实流程 |
| 第三方登录图标 | 删除（仅保留可选 GitHub OAuth） | 避免“看起来没做完” |
| 忘记密码 | 接入真实页面或先移除入口 | P0 账号闭环完成后恢复 |
| `mock.ts` / `publicNoteMockMap` | 删除或迁移到测试 fixture | 不进入生产代码 |
| `Subtotal` | 先确认产品定位：有用则接入真实数据，无用则删除 | — |
| 假收藏 / 假评论 | 收藏接 `DocumentFavorite`；评论无计划则删按钮 | 见功能区 |
| `console.log` | 全部清除，替换为错误上报/结构化日志 | — |
| 注释掉的旧入口 | 删除死代码 | — |

## 3. 修复质量门禁

### 3.1 测试修复

文件：`scripts/migrate-core.test.ts`

- 补齐 mock 的 `db.repository.findFirst`、`db.message.upsert` 等方法与对应类型。
- 运行 `pnpm test` 确保 69+ 用例全绿。
- 清理 `tsconfig.tsbuildinfo` 造成的 EPERM（确认 `tsconfig` `incremental` 配置或 `.gitignore`）。

### 3.2 Lint 修复

- 逐文件修复 19 个 errors；warnings 尽量清零（至少 CI 中 errors 为 0）。
- `tailwind.config.js` 改用 ESM 或统一 `eslint-disable` 策略，与项目 `package.json` `"type"` 对齐。
- `eslint.config.mjs` 补充针对测试/脚本的合理 override，而不是全局放宽。

### 3.3 新增 CI

新增文件：`.github/workflows/ci.yml`

参考 `ixartz/Next-js-Boilerplate`：

```yaml
name: CI

on:
  push:
    branches: [master, develop]
  pull_request:

jobs:
  quality:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_USER: postgres
          POSTGRES_PASSWORD: postgres
          POSTGRES_DB: haha_note_test
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U postgres -d haha_note_test"
          --health-interval 10s
          --health-timeout 5s
          --health-retries 5
    env:
      DATABASE_URL: postgresql://postgres:postgres@localhost:5432/haha_note_test?schema=public
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with:
          version: 10.18.3
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm db:deploy
      - run: pnpm lint
      - run: pnpm typecheck
      - run: pnpm test
      - run: pnpm build
        env:
          # Next.js 构建需要的非数据库配置；敏感值统一放 GitHub Secrets
          DATABASE_URL: postgresql://postgres:postgres@localhost:5432/haha_note_test?schema=public
          NEXTAUTH_SECRET: ${{ secrets.CI_NEXTAUTH_SECRET }}
          NEXT_PUBLIC_APP_URL: http://localhost:3000
```

补充建议：

- 添加 `.github/pull_request_template.md`（变更说明、测试方式、截图、影响范围）
- 添加 `CODEOWNERS`（可选）
- P1 增加第一条 Playwright 主旅程；P2 扩展完整 E2E 套件
- 可选：`commitlint` + `husky` 规范提交信息

### 3.4 全局错误与空态

- 新增 `app/error.tsx`（客户端错误边界 + Sentry 上报 + 重试）
- 新增 `app/not-found.tsx`
- 新增 `app/loading.tsx` 或按路由补齐 `loading.tsx`
- 统一 `HAEmpty` / `HAError` / `HASkeleton` 在列表页的使用

## 4. 安全与运维基线（与清理同步）

| 项 | 方案 |
|----|------|
| 全局安全头 | `next.config.ts` 配置 `headers()`：CSP、X-Frame-Options、Referrer-Policy、Permissions-Policy；生产启用 HSTS |
| 限流 | 登录、注册、找回密码、AI 对话、上传、性能上报 |
| 输入校验 | 所有 API 使用 Zod；错误不返回堆栈 |
| 环境变量 | 使用 `src/lib/env.ts` + Zod 统一校验；`.env.example` 保持完整 |
| CSRF/同源 | 已完成（2026-12-18）：在 `proxy` 中统一校验 `Origin`/`Host`/协议及 `ha_note_csrf_token` Cookie + `x-csrf-token` 请求头；webhook 后续使用独立签名。详见 [07-security-baseline.md](./07-security-baseline.md) |
| 会话实时校验 | access/refresh token 携带 `sessionId`，每次受保护请求校验 Session 和 User 当前状态 |
| 可观测性 | 全链路 request id；结构化日志默认脱敏；Sentry scope 关联 request id；RUM 使用 `web-vitals` |
| 性能可信度 | `<20` 探索性、`20–99` 低置信度、`100+` 可信；原始事件仅管理员诊断区可见 |
| 健康检查 | `GET /api/health`：DB 连通、版本、uptime |
| 异常监控 | Sentry 已有；补齐 `error.tsx` 上报、用户上下文（脱敏） |
| 数据清理 | 性能事件 30 天清理；回收站 30 天清理 |

## 5. 文件改动清单

| 文件 | 操作 |
|------|------|
| `.github/workflows/ci.yml` | 新增 |
| `.github/pull_request_template.md` | 新增（可选） |
| `scripts/migrate-core.test.ts` | 补 mock 与类型，修复 3 个失败用例 |
| `src/hooks/layer/useSideBar.ts` | 修复 Hooks 违规 |
| `src/lib/mongodb.ts` | 去除 `any`，补类型 |
| `src/scripts/seed-collections.ts` | 统一模块导入方式 |
| `src/utils/empty.tsx` | 修复 lint |
| `tailwind.config.js` | 修复 `require()` 与 ESM 混用，并改为消费设计 token/CSS 变量 |
| `app/error.tsx` / `app/not-found.tsx` / `app/loading.tsx` | 新增 |
| `src/components/common/HAUploadFileModal/index.tsx` | 隐藏占位入口或接真实上传 |
| `src/components/layout/PersonalCenter/index.tsx` | 删除入口/替换为真实设置页 |
| `src/components/layout/Stroll/**`、`app/stroll-recommend/**` | 移出主导航或删除 |
| `src/constants/config.ts/mock.ts` | 删除或迁移到测试 fixture |
| `app/login/components/other_login/index.tsx` | 删除 |
| `src/components/common/HAEditor/components/EditorHeader/index.tsx` | 收藏接真实 API，删除假评论或补全 |
| `src/components/layout/AIWritingHome/**` | 删除未使用状态与被注释的旧入口 |
| `src/components/layout/SideBar/index.tsx` | 修 key、受控选中、条件入口 |

## 6. 验收标准

- [ ] `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build` 全部通过
- [ ] 存在 `.github/workflows/ci.yml`，push/PR 自动运行
- [ ] 主导航与演示动线中无任何硬编码 mock / 占位提示 / 假按钮
- [ ] 代码中无 `console.log`（测试/脚本例外需明确）
- [ ] 有全局 `error.tsx` / `not-found.tsx`
- [ ] 安全头、限流、环境变量校验到位
- [x] Cookie 认证写请求具备全局同源与 CSRF 校验（2026-12-18，见 [07-security-baseline.md](./07-security-baseline.md)）
- [ ] 性能上报有采样、限流与 30 天清理策略
# 注：本文件作为计划基线，后续改造完成时同步勾选验收项。
