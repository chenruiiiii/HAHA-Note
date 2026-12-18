# 03 · 对标语雀的功能补齐路线

> 目标：明确“从 Demo 到可上线产品”还需要哪些功能，以及每项功能的实现方式。
> 对标：语雀（核心参照）、Notion、Outline、Docmost、Blinko、Karakeep、SiYuan。
> 最终阶段与安全口径以 `05-grilling-decisions.md` 为准。

## 1. 现状能力盘点

已存在（模型/接口/页面）：

- 认证：登录、登出、刷新 Token（`/api/login`、`/api/logout`、`/api/auth/refresh`）；token 绑定 `sessionId`，Prisma 模式实时校验 Session 与用户启用状态；`Session` 表含 `userAgent` / `ipHash` / `lastSeenAt`（5 分钟节流更新）/ `revokedAt`
- 知识库：`Repository`（含 `visibility` / `coverUrl` / `deletedAt` 字段）、`RepositoryFavorite`、`RepositoryMember`（OWNER / EDITOR / VIEWER）
- 文档：`Document`（`content` Json / `contentHtml` / `contentText` / `summary` / `version` / `status` / `deletedAt`）、`DocumentRevision`（版本表）、`DocumentFavorite`、`DocumentShareLink`（`tokenHash` / `expiresAt` / `revokedAt`）
- AI：`Conversation`、`Message`、`Asset`、`MessageAsset`；AI 写作/对话与流式渲染；Chat 附件上传
- 活动与探索：`Activity`（5 种事件）、`ExploreArticle`
- 基础页面：首页最近编辑/浏览、知识库、文档编辑、公开笔记、收藏、AI 对话、个人中心（占位）、逛逛（占位）、性能监控（公开）

主要缺口：

| 分类 | 缺口 |
|------|------|
| 账号 | 无注册、无找回密码、无登录设备管理、个人中心硬编码 |
| 知识库 | 文档无层级（无 `parentId` / `sortOrder`）、成员管理无 UI/API、无标签、回收站缺失 |
| 文档 | 图片/附件上传是占位；编辑器能力有限；版本历史无 UI；无评论 |
| 检索 | 无全局搜索 API/页面，`contentText` 未建索引 |
| 分享 | `DocumentShareLink` 已有但未形成真实分享闭环（生成/撤销/有效期/密码） |
| 管理 | 只有性能监控（且公开），无用户/内容/审计/健康检查 |
| 导入导出 | 仅有前端导出 HTML/TXT；`mammoth`/`unpdf`/`word-extractor` 未用于产品功能 |

## 2. 功能优先级

> 顺序原则：先把项目做成可信、可部署的产品，再完成知识沉淀主闭环，最后投入团队协作和 AI 差异化。不要把“功能数量”当作进度指标。

| 档位 | 功能 | 目标 |
|------|------|------|
| P0 可信基础 | 质量门禁、占位清理、统一 UI 基座、账号闭环、设备管理、管理员性能页、同源/CSRF 安全基线、可观测性、375px/WCAG 基础 | 面试官 clone 后能跑绿；普通用户看不到半成品或调试数据 |
| P1 核心知识闭环 | 目录树、真实上传、版本历史、分享、回收站、权限感知搜索、基础权限矩阵、真实收藏 | 完成从建库到找回内容的完整旅程 |
| P2 团队与差异化 | 成员管理 UI、知识库高级设置、标签、导入导出、划词 AI/文档问答、管理员扩展、GitHub OAuth、暗色模式 | 形成可讲清楚的差异化亮点，而不是无限扩功能 |

## 3. P0 详细方案

### 3.1 账号闭环（对照：语雀、所有 SaaS）

新增：

- 页面：`app/register/page.tsx`、`app/forgot-password/page.tsx`、`app/reset-password/page.tsx`
- API：
  - `POST /api/auth/register`（用户名/邮箱 + 密码，Zod 校验，密码强度，bcrypt hash）
  - `POST /api/auth/forgot-password`（生成一次性重置 token，过期时间，邮件发送）
  - `POST /api/auth/reset-password`（校验 token，更新 `passwordHash`，撤销旧的 `Session`）
- 邮件：接入 Resend / Nodemailer SMTP，模板放 `src/server/mail/`（新增）
- 限流：登录、注册、找回密码接口使用 PostgreSQL 固定窗口限流
- 登录页清理：删除微信/支付宝/Apple 占位入口；“忘记密码”链接指向真实页面
- 身份规范化：注册、登录、邀请统一使用 `trim + NFKC + lower-case` 后的归一化字段

Schema 关注点：

- 现有 `User` 已有 `email`、`passwordResetRequired`、`enabled`，基本够用
- 新增 `PasswordResetToken`（`tokenHash`、`userId`、`expiresAt`、`usedAt`）
- 增加 `usernameNormalized` / `emailNormalized`，唯一约束建在规范化字段上

### 3.2 个人设置与登录设备管理（对照：语雀）

- 将 `src/components/layout/PersonalCenter/index.tsx` 的硬编码资料替换成真实设置页
- 基本资料：昵称、简介、邮箱；头像先使用系统默认/预设头像，真实头像上传在 P1 上传能力完成后接入
- 安全设置：修改密码、登录设备列表、撤销其他设备、退出全部设备
- 我的内容：我的知识库、公开文档、收藏入口
- 登录设备 API：
  - `GET /api/auth/sessions`：设备、IP hash、最近时间、是否当前设备
  - `DELETE /api/auth/sessions/:id`：撤销指定会话
  - `DELETE /api/auth/sessions`：撤销除当前设备外的所有会话
- 所有 Session 操作必须校验当前用户身份和 `sessionId`，撤销后下一次请求立即失效

### 3.3 管理员运维与质量基础

- 性能监控迁移到 `/admin/performance`，仅管理员可见，详见 `02-admin-performance.md`
- 增加 `GET /api/health`：数据库连通性、版本、uptime
- 增加 request id、结构化日志、Sentry 用户上下文和基础告警；日志必须脱敏
- 修复 lint/typecheck/test/build，建立 CI、disposable PostgreSQL、`prisma migrate deploy` 和幂等 seed，详见 `04-cleanup-and-quality-gates.md`
- 清理用户可见的 mock、占位文案、假按钮、假社交数据和 `console.log`

### 3.4 移动端与可访问性基础

- 核心页面（首页、知识库、编辑器、登录、管理后台）在 375px 宽度可用且不横向滚动
- 键盘可操作、可见 focus、表单 label、语义标题、图片 alt
- 对比度、`prefers-reduced-motion`、错误提示与 loading 状态纳入 P0 验收
- 不在 P0 追求完整视觉精修；先保证布局、组件和交互基线一致

## 4. P1 详细方案

### 4.1 文档目录树与排序（对照：语雀）

Schema 变更（`prisma/schema.prisma`）：

```prisma
model Document {
  // 现有字段...
  parentId  String?  @map("parent_id")
  sortOrder Int      @default(0) @map("sort_order")

  parent   Document?  @relation("DocumentTree", fields: [parentId], references: [id], onDelete: Cascade)
  children Document[] @relation("DocumentTree")

  @@index([repositoryId, parentId, sortOrder])
}
```

接口/功能：

- `GET /api/repositories/:id/tree`：返回知识库内文档树（id/title/parentId/sortOrder/children）
- 新建子文档：`POST /api/documents` 支持 `parentId`
- 移动/排序：`PATCH /api/documents/:id/move`（`parentId` + `targetIndex`），同级批量重排 `sortOrder`
- 删除：软删除（`deletedAt`），子文档统一软删，恢复时恢复整棵子树
- UI：`RepoSide` 改为可展开/折叠/拖拽的目录树；编辑器显示面包屑；节点悬浮提供新建子文档、重命名、删除
- 约束：禁止移动到自身或后代之下；服务端做循环检测

### 4.2 真实图片/附件上传（对照：语雀、Notion、Blinko）

- 存储：Neon Object Storage 或 S3/R2；数据库只存元数据，不存二进制
- 新增 API：
  - `POST /api/assets`（预签名或服务端上传）：校验 MIME 白名单、大小上限（图片 10MB，附件 20MB）、用户配额
  - `GET /api/assets/:id`：按文档权限返回短时签名 URL 或授权代理
  - `DELETE /api/assets/:id`：软删并异步清理孤儿对象
- Schema：复用 `Asset`；新增 `DocumentAsset`（documentId + assetId + position）或在文档 content JSON 中引用 assetId
- 编辑器：图片按钮、粘贴截图、拖拽上传、进度、失败重试、删除确认
- 替换 `HAUploadFileModal` 和工具栏中的“后续接上传接口”占位提示

### 4.3 版本历史与回收站（对照：语雀）

版本历史：

- 复用 `DocumentRevision`，补齐查询/回滚接口：
  - `GET /api/documents/:id/revisions`（分页列表）
  - `GET /api/documents/:id/revisions/:version`（预览）
  - `POST /api/documents/:id/revisions/:version/restore`（恢复时创建新 revision）
- UI：编辑器顶栏「历史版本」抽屉，展示时间、作者、摘要、预览和回滚
- 权限：OWNER/EDITOR 可回滚，VIEWER 只读
- 历史版本永不覆盖；恢复操作写入审计日志

回收站：

- `Document.deletedAt`、`Repository.deletedAt` 已有
- 新增 `GET /api/trash`、文档/知识库恢复接口、彻底删除接口
- UI：侧栏或设置页「回收站」，显示剩余保留天数和二次确认
- 每日清理 `deletedAt < now - 30d` 的记录，并记录清理数量

### 4.4 基础权限、分享与收藏

权限矩阵：

- 统一 `NONE | READ | WRITE | MANAGE` 能力判断，覆盖管理员、知识库可见性、成员角色、软删除状态
- 无权访问统一返回 404，避免通过 403 暴露资源存在
- API、页面、搜索、分享和上传共用同一权限模块，禁止各路由自行判断

分享：

- `DocumentShareLink` 补齐生成/列表/撤销接口
- 分享 token 只存 SHA-256 hash；明文只在创建时返回一次
- 支持有效期、访问次数、最近访问时间、撤销；公开页校验文档发布状态、仓库可见性和删除状态
- 公开页 `app/public-note/[token]` 与真实分享 API 联通

收藏：

- `DocumentFavorite` / `RepositoryFavorite` 已有模型
- 接通真实 API，替换 `EditorHeader` 的 `useState(false)` 假收藏
- `/collect` 展示真实收藏列表，支持取消收藏和跳转

### 4.5 权限感知全局搜索（对照：语雀 Cmd+K、Notion、Outline）

- 新增 `GET /api/search?q=&repositoryId=&type=&page=`
- 检索字段：`Document.title`、`contentText`、`summary`；返回高亮片段
- 索引：PostgreSQL `pg_trgm` + GIN；保存文档时同步维护 `contentText`
- UI：顶栏搜索入口 + `Cmd/Ctrl + K` 命令面板，键盘上下选择、回车跳转
- 权限过滤：只能搜索当前用户可读的知识库和文档；软删除、无权限内容不得进入结果
- 验收：新建文档后可被搜索到；他人私有文档和已删除文档永远搜不到

### 4.6 编辑器核心能力

当前工具栏只有撤销/重做、H1、粗体、斜体、删除线、列表、引用、代码块、分割线。按收益补充：

1. H2–H6 标题选择
2. 表格
3. 链接
4. 图片/附件上传（依赖 4.2）
5. 任务列表（checkbox）
6. 代码块语言与语法高亮
7. 目录（TOC，复用 `EditorOutline`）
8. Slash 命令菜单
9. Markdown 快捷输入
10. 保留结构化内容导出能力，为 P2 的 Markdown/PDF 导出做基础

交互约定：

- 工具栏按钮有 Tooltip、active 态和快捷键提示
- 保存状态明确：已保存 / 保存中 / 未保存 / 冲突 / 离线
- 自动保存、冲突提示和版本历史在 UI 中可观察

### 4.7 P1 验证闭环

- PostgreSQL 集成测试：注册、重置密码、Session 撤销、角色矩阵、目录移动、上传、分享过期/撤销、搜索隔离、回收站
- 第一条 Playwright 主旅程：注册/登录 → 建库 → 目录树建文档 → 编辑/自动保存 → 上传 → 版本恢复 → 分享 → 搜索 → 回收站
- 桌面与 375px 各跑一次；关键路径失败时阻断 CI

## 5. P2 详细方案

### 5.1 成员管理与知识库设置（对照：语雀团队知识库）

- 成员列表、邀请、修改角色、移除成员；仅 OWNER 可管理，最后一名 OWNER 不可删除
- 知识库设置：标题、描述、封面、可见性（PRIVATE / UNLISTED / PUBLIC）
- 删除知识库进入回收站；成员变更和权限变更写审计日志
- UI 参考 Outline/Docmost 的成员/权限面板，服务端权限与前端按钮状态一致

### 5.2 标签

- 新增 `Tag`、`DocumentTag`、`RepositoryTag`
- 标签 CRUD、文档/知识库分配、按标签筛选
- 标签建议只从当前用户可访问资源派生，管理员负责清理孤儿标签
- 搜索支持标签过滤，但不允许通过标签推断私有资源

### 5.3 导入导出（对照：语雀）

- 已安装依赖：`mammoth`（Word）、`unpdf`（PDF）、`word-extractor`
- 导入：`.md` / `.docx`，后续可选 `.pdf`；校验大小、类型、内容安全和写权限
- 导出：Markdown / PDF；文件名安全处理；无权用户不得导出
- 知识库整体导出 zip 作为可选增强

### 5.4 AI 差异化（对照：语雀 AI、Notion AI）

- 划词操作：润色、改写、总结、翻译、扩写（编辑器 bubble menu）
- 文档摘要/问答：基于当前文档 `contentText`，先做权限校验和上下文截断
- 知识库问答/RAG 为可选增强，不纳入首个可上线版本
- 只选 1–2 项做完整；记录首 token、总耗时、成功率和 token 数，不记录正文/提示词
- AI 结果必须由用户显式接受后才写回文档，禁止自动修改

### 5.5 管理员扩展、OAuth 与暗色模式

- 用户管理：搜索、启用/禁用、角色调整，最后一名管理员保护
- 内容管理：公开知识库/文档下架，下架后从公开页、搜索和 sitemap 消失
- 审计日志：actor/action/target/request id/time 筛选，元数据脱敏
- 可选 GitHub OAuth：state 校验、账号绑定、配置缺失时不显示入口
- 暗色模式：复用同一 token 和 Ant Design algorithm，持久化选择并避免首屏闪烁

### 5.6 完整 E2E 与发布演练

- Playwright 覆盖 AI 划词/文档问答、成员管理、标签筛选、管理员用户/内容/审计、暗色模式
- 生产式部署演练：Vercel + Neon PostgreSQL + S3 兼容存储 + Resend/SMTP
- 验证 `prisma migrate deploy`、`/api/health`、邮件、对象存储、清理任务、分享访问和管理员面板
- 安全审计：Cookie、CSRF、Session 撤销、IDOR、管理员降权、上传校验、分享 token、XSS、SSRF 和限流覆盖

## 6. 明确不做 / 弱化

| 功能 | 决策 |
|------|------|
| 逛逛推荐 `ExploreArticle` | 删除入口或移出主导航，不与知识库主线竞争 |
| 社交关注 / 粉丝 | 删除（当前个人中心为硬编码） |
| 微信 / 支付宝 / Apple 登录 | 删除占位图标；只保留可选 GitHub OAuth |
| 实时多人协同（Yjs / CRDT / OT） | 不做，文档中明确写明边界 |
| 付费 / 企业版 / 审批流 | 不做 |
| 移动 App / 小程序 | 不做，仅保证响应式可用 |
| 评论流 / 通知中心 / 企业级多租户 | 当前不做，避免扩大范围 |

## 7. Schema 增量汇总

| 表 / 字段 | 用途 |
|-----------|------|
| `Document.parentId`、`Document.sortOrder` | 目录树与排序 |
| `PasswordResetToken` | 找回密码 |
| `User.usernameNormalized`、`User.emailNormalized` | 身份唯一性 |
| `DocumentAsset`（或 content JSON 引用） | 文档附件 |
| `Tag`、`DocumentTag`、`RepositoryTag` | 标签 |
| `DocumentShareLink.passwordHash`、`viewCount`、`lastAccessedAt`（可选） | 分享治理 |
| `RateLimitBucket` | PostgreSQL 固定窗口限流 |
| `AuditLog` / `requestId` | 管理员审计和链路追踪 |

## 8. 验收标准

- [ ] 新用户可自助注册、登录、找回密码并管理登录设备
- [ ] 普通用户看不到性能入口，直接访问管理员路由或 API 被拒绝
- [ ] 知识库内可建多级文档目录并拖拽排序，循环移动被拒绝
- [ ] 编辑器可上传图片/附件并在文档中展示
- [ ] Cmd+K 可搜索标题与正文，且不会搜到无权或已删除内容
- [ ] 可查看历史版本并回滚；误删可从回收站恢复
- [ ] 成员权限与分享链接按矩阵生效并有测试
- [ ] 个人设置为真实数据，无硬编码
- [ ] AI 至少完成一个差异化场景（划词润色或文档问答）
- [ ] 所有新增 API 有 Zod 校验、鉴权、同源/CSRF 校验与限流
- [ ] P1 主旅程在桌面和 375px 下通过 Playwright

> 进展（2026-12-18）：全局同源/CSRF 基线已完成（OpenSpec 2.6，见 [07-security-baseline.md](./07-security-baseline.md)）；认证会话绑定与活跃状态已完成主体实现（OpenSpec 2.5 部分完成，见 [08-session-binding.md](./08-session-binding.md)），密码重置（3.6）与设备管理（3.7/3.8）仍待补齐。Zod 输入校验、API 鉴权和限流仍按各功能点逐项补齐，因此“所有新增 API 有 Zod 校验、鉴权、同源/CSRF 校验与限流”保持未勾选。
