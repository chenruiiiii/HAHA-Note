# 05 · grill-me 对抗式审查与最终决策

> 决策方式：用户已授权按照推荐方案执行，无需逐项确认。本文件记录审查结论；完整问答保存在 OpenSpec change 的 `grilling.md` 中。

## 1. 产品定位

- 继续定位「语雀 Lite」：个人开发者、技术创作者和 2–10 人小团队。
- 核心任务是知识沉淀、检索、分享和 AI 辅助，不以公共社区、推荐流和社交增长为主线。
- 不把“功能数量”作为进度指标，改用三个可独立演示的纵向切片。

## 2. 最终阶段切片

### P0 · 可信基础

- 质量门禁：lint、typecheck、test、build、CI、disposable PostgreSQL、`prisma migrate deploy`。
- 清理硬编码 mock、占位文案、假社交数据和无效登录入口。
- 统一 UI token、应用外壳、核心共享组件、375px 响应式和 WCAG 2.1 AA 基础。
- 注册、找回/重置密码、Session 设备管理。
- 管理员专属性能入口、`web-vitals`、request id、结构化日志、Sentry 和健康检查。
- 幂等 seed 脚本，所有演示数据来自真实数据库。

### P1 · 核心知识闭环

- 文档目录树、移动/排序和循环校验。
- 真实图片/附件上传、版本历史与恢复、收藏。
- 知识库基础权限矩阵、可见性、分享链接生命周期。
- 权限感知全局搜索、回收站恢复/彻底删除。
- PostgreSQL 集成测试和第一条 Playwright 主旅程。

### P2 · 团队与差异化

- 成员管理 UI、标题/描述/封面/可见性设置、标签。
- Markdown/Word 导入、Markdown/PDF 导出。
- 划词 AI（润色/改写/总结/翻译/扩写）和文档摘要/问答。
- 管理员用户/内容/审计、可选 GitHub OAuth、暗色模式。
- 完整 Playwright、安全审查和生产式发布演练。

## 3. 关键安全决策

- access/refresh token 增加 `sessionId`；受保护 API 必须校验 Session 未撤销、未过期且 User 仍启用。
- `lastSeenAt` 最多每 5 分钟更新一次，避免每次请求写放大。
- 管理员权限不能只信旧 JWT，必须查询数据库当前 `role` 和 `enabled`。
- 所有 Cookie 认证的非 GET 请求检查 `Origin`/`Host`，并使用自定义 CSRF header。
- 注册、登录、邀请使用 `trim + NFKC + lower-case` 后的规范化身份字段。
- 无权资源统一返回 404；分享 token 只存 SHA-256 hash，原始 token 只返回一次。
- 私有资产通过短时签名 URL 或授权代理访问，数据库不存二进制文件。

## 4. UI 决策

- 方向：暖灰背景、白色内容纸面、低对比边框、珊瑚橙 `#E85D3D` 唯一品牌强调色。
- `src/design/tokens.ts` 是唯一字面量来源，CSS、Tailwind、Ant Design 全部从 token 派生。
- 主导航收敛为：首页、知识库、AI 写作、收藏；搜索放顶栏；管理员入口独立分组。
- 移出普通用户性能入口和逛逛主线。
- P0 只做 token、外壳、核心页面和共享状态组件；暗色模式和逐页精修留在 P2。
- 键盘操作、可见 focus、表单 label、语义标题、对比度、`prefers-reduced-motion` 和 375px 无横向滚动是基础验收项。

## 5. 性能与可观测性决策

- 使用 `web-vitals` 或 Next.js `useReportWebVitals`，不自研 PerformanceObserver。
- 指标：LCP/INP/CLS P75、AI 首 token P75、AI 总耗时 P75、API 成功率、样本量、更新时间。
- 样本可信度：`<20` 为探索性，`20–99` 为低置信度，`100+` 为可信。
- 原始事件表只放在管理员诊断折叠区，不作为默认视图。
- request id 同时出现在响应头、日志、Sentry 和审计记录中；默认脱敏 token、Cookie、密码、正文、提示词、完整邮箱和连接串。
- 性能事件默认保留 30 天，由受保护清理任务执行并记录结果。

## 6. 技术取舍

- 搜索继续使用 PostgreSQL `pg_trgm` + GIN，不引入 Elasticsearch/Meilisearch。
- 限流继续使用 PostgreSQL 固定窗口并保留适配器接口，不引入 Redis。
- 标签使用 `Tag` + `DocumentTag`/`RepositoryTag`，标签只从用户可访问资源派生。
- 版本历史复用 `DocumentRevision`，恢复旧版本创建新 revision，不覆盖历史。
- AI 留在 P2，但作为差异化亮点；必须先完成文档读权限校验。
- 推荐生产组合：Vercel + Neon PostgreSQL + S3 兼容对象存储 + Resend；本地保留适配器和 SMTP 备选。

## 7. 测试与面试交付

- PostgreSQL 集成测试覆盖注册、重置、Session 撤销、角色矩阵、目录移动、分享过期/撤销、搜索隔离和回收站。
- Playwright 覆盖注册登录、建库建文档、编辑/自动保存、上传、版本恢复、分享、搜索、回收站、管理员性能和 AI 主旅程。
- 固定 8 分钟演示：注册/登录 → 建知识库 → 目录树建文档 → 编辑/上传 → 版本历史 → 分享 → 搜索 → AI → 回收站 → 管理员性能页。
- 作品集说明问题、目标用户、架构图、关键取舍、权限模型、性能指标、测试策略、已知限制和下一步。
- 最终标准：OpenSpec strict validation 通过，三个切片都有退出条件，关键流程有测试或可观察验收。
