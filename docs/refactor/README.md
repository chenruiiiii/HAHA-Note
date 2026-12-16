# HAHA-Note 产品化重构方案

> 编写日期：2026-12-16  
> 状态：方案设计阶段，尚未开始代码改动  
> 适用范围：`master` 分支及后续 `codex/` 改造分支

## 1. 背景与目标

当前项目更接近“功能验证 Demo”，距离可上线、可展示的产品还有差距：

- 工程门禁不绿（`pnpm test`、`pnpm typecheck`、`pnpm lint` 均存在失败），且无 CI。
- 存在大量可见占位：个人中心、推荐详情、上传弹窗、第三方登录等均为硬编码或“后续接接口”提示。
- 性能监控对所有登录用户公开，缺少管理员鉴权与数据治理，指标展示偏调试而非产品化。
- UI 缺少统一设计 token，主色、圆角、间距、图标颜色多套体系并存，整体观感单调。
- 与语雀等真实产品相比，缺少注册/找回密码、知识库目录树、真实上传、全局搜索、版本历史 UI、回收站等核心闭环。

本系列文档的目标：把项目收敛为 **「语雀 Lite」** —— 个人/小团队知识库 + 版本化文档 + AI 写作助手 + 可控分享 + 管理员运维后台。

## 2. 目标产品边界

核心业务闭环（面试演示动线）：

```text
注册/登录 → 创建知识库 → 目录树内新建文档 → 编辑（图片/表格/自动保存）
→ 版本历史 → 生成分享链接 → 全局搜索 → AI 润色/文档问答
→ 管理员访问 /admin/performance 查看指标
```

明确弱化或不做：

- 社区推荐/逛逛信息流、社交关注/粉丝 → 删除或移出主导航
- 微信/支付宝/Apple 第三方登录 → 删除，仅保留 GitHub OAuth（可选）
- 实时多人协同编辑（Yjs/CRDT）→ 不做，文档中明确说明边界
- 企业付费/审批流/移动 App → 不做

## 3. 对标参考

### 3.1 同类产品

| 项目 | 参考点 |
|------|--------|
| 语雀 | 知识库目录树、版本历史、回收站、成员权限、分享链接、全局搜索、导入导出、AI 能力 |
| Notion | Slash 命令、块编辑器、Cmd+K、文档内 AI、极简三栏布局 |
| Outline / Docmost | 团队知识库权限模型、评论、版本历史、搜索 |
| Blinko | Next.js + Tailwind 的 AI 笔记产品，卡片/主色/交互参考 |
| Karakeep | 统一设计 token、卡片 hover、收藏与检索 |
| SiYuan | 知识工作空间的信息组织与 AI 协作边界 |

### 3.2 工程与 Skills 参考

| 名称 | 用途 |
|------|------|
| `addyosmani/agent-skills` | spec / plan / build / test / review / webperf / a11y / code-simplify |
| `addyosmani/web-quality-skills` | Core Web Vitals 阈值与审计（LCP ≤ 2.5s、INP ≤ 200ms、CLS ≤ 0.1） |
| `cloudflare/security-audit-skill` | 认证、API、上传、权限模块安全审计 |
| `ixartz/Next-js-Boilerplate` | CI、ESLint、Vitest、Playwright、Sentry 工程化对照 |
| `better-auth/better-auth` | 会话轮换、限流、CSRF 等认证安全设计参考 |
| `microsoft/playwright` | 关键用户流程 E2E 测试 |

## 4. 文档索引

| 文档 | 内容 | 优先级 |
|------|------|--------|
| [01-ui-redesign.md](./01-ui-redesign.md) | 统一设计 token、侧栏/卡片/顶栏重做、字体与暗色模式 | P1（视觉先行） |
| [02-admin-performance.md](./02-admin-performance.md) | 性能监控改为管理员专属：鉴权、路由迁移、指标精简、限流与清理 | P0 |
| [03-feature-roadmap.md](./03-feature-roadmap.md) | 对照语雀补齐上线所需功能：账号闭环、目录树、上传、搜索、版本、权限等 | P0/P1/P2 |
| [04-cleanup-and-quality-gates.md](./04-cleanup-and-quality-gates.md) | 清理 mock/占位、修复 lint/test/typecheck、新增 CI 工作流 | P0 |

## 5. 总体优先级路线图

| 批次 | 内容 | 目标 |
|------|------|------|
| 第一批（P0） | 修复测试/类型/Lint；新增 `.github/workflows/ci.yml`；清理可见占位；性能监控管理员化 | 面试官 clone 后可以一键跑绿，且看不到半成品 |
| 第二批（P0） | 账号闭环（注册/找回密码/登录设备）、文档目录树、真实上传、全局搜索、版本历史/回收站 | 补齐“能上线”的核心功能门槛 |
| 第三批（P1） | UI 设计系统重构、权限与分享闭环、编辑器能力、个人设置、标签与收藏 | 提升产品完整度与视觉专业度 |
| 第四批（P2） | 划词 AI、文档问答、导入导出、管理员后台扩展、暗色模式、Playwright E2E | 形成校招面试差异化亮点 |

## 6. 常用验收标准（Definition of Done）

后续任何一项改造完成时，至少满足：

- [ ] `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build` 全部通过
- [ ] 新增或修改的 API 有权限校验与输入校验（Zod）
- [ ] 涉及用户可见的页面有 loading / empty / error 三态
- [ ] 不引入新的硬编码 mock 数据或 `console.log`
- [ ] 关键流程有对应测试（单测或 E2E）
- [ ] 相关文档同步更新
