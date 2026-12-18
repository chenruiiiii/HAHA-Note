# HAHA-Note 产品化重构方案

> 编写日期：2026-12-16
> 状态：方案设计已完成（含 grill-me 对抗式审查），已进入按功能分支实施阶段；进度见 [06-delivery-log.md](./06-delivery-log.md)
> 适用范围：`master` 分支及后续 `fix/*` 功能分支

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
→ 回收站 → 管理员访问 /admin/performance 查看指标
```

明确弱化或不做：

- 社区推荐/逛逛信息流、社交关注/粉丝 → 删除或移出主导航
- 微信/支付宝/Apple 第三方登录 → 删除，仅保留 GitHub OAuth（可选）
- 实时多人协同编辑（Yjs/CRDT）→ 不做，文档中明确说明边界
- 企业付费/审批流/移动 App → 不做
- 评论流、通知中心、企业级多租户 → 不作为当前范围

## 3. 对标参考

### 3.1 同类产品

| 项目 | 参考点 |
|------|--------|
| 语雀 | 知识库目录树、版本历史、回收站、成员权限、分享链接、全局搜索、导入导出、AI 能力 |
| Notion | Slash 命令、块编辑器、Cmd+K、文档内 AI、极简三栏布局 |
| Outline / Docmost | 团队知识库权限模型、版本历史、搜索与文档组织 |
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
| [01-ui-redesign.md](./01-ui-redesign.md) | 统一设计 token、侧栏/卡片/顶栏重做、字体与暗色模式 | P0（基础）/ P2（暗色与精修） |
| [02-admin-performance.md](./02-admin-performance.md) | 性能监控改为管理员专属：鉴权、路由迁移、指标精简、限流与清理 | P0 |
| [03-feature-roadmap.md](./03-feature-roadmap.md) | 对照语雀补齐上线所需功能：账号闭环、目录树、上传、搜索、版本、权限等 | P0/P1/P2 |
| [04-cleanup-and-quality-gates.md](./04-cleanup-and-quality-gates.md) | 清理 mock/占位、修复 lint/test/typecheck、新增 CI 工作流 | P0 |
| [05-grilling-decisions.md](./05-grilling-decisions.md) | grill-me 对抗式审查后的最终决策、阶段切片和验收口径 | 决策基线 |
| [06-delivery-log.md](./06-delivery-log.md) | 每个功能分支的实现、验证、合并影响与回滚记录 | 持续更新 |
| [07-security-baseline.md](./07-security-baseline.md) | 全局同源校验、CSRF 双提交令牌与客户端接入覆盖 | P0（已完成） |
| [08-session-binding.md](./08-session-binding.md) | 认证令牌绑定 Session、实时失效校验、5 分钟活跃时间与 proxy 补发 | P0（部分完成，待 3.6） |

## 5. 总体优先级路线图

| 批次 | 内容 | 目标 |
|------|------|------|
| P0「可信基础」 | 修复测试/类型/Lint；新增 CI；清理可见占位；统一 UI 基座；账号闭环；管理员性能监控；可观测性 | 面试官 clone 后可以一键跑绿，普通用户看不到半成品和调试数据 |
| P1「核心知识闭环」 | 目录树、真实上传、版本历史、分享、回收站、权限感知搜索、基础成员权限 | 完成从建库到找回内容的真实产品闭环 |
| P2「团队与差异化」 | 成员管理 UI、标签、导入导出、AI 划词/文档问答、管理员扩展、OAuth、暗色模式 | 形成校招面试差异化亮点和可扩展边界 |

## 6. 常用验收标准（Definition of Done）

后续任何一项改造完成时，至少满足：

- [ ] `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build` 全部通过
- [ ] CI 使用 disposable PostgreSQL 并通过 `prisma migrate deploy`
- [ ] 新增或修改的 API 有权限校验、同源/CSRF 校验与输入校验（Zod）
- [ ] 涉及用户可见的页面有 loading / empty / error 三态
- [ ] 不引入新的硬编码 mock 数据或 `console.log`
- [ ] 关键流程有对应测试（单测、集成或 E2E）
- [ ] 性能数据只对管理员可见，并显示样本量和可信度
- [ ] 相关文档同步更新
