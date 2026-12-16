# 03 · 对标语雀的功能补齐路线

> 目标：明确“从 Demo 到可上线产品”还需要哪些功能，以及每项功能的实现方式。  
> 对标：语雀（核心参照）、Notion、Outline、Docmost、Blinko、Karakeep、SiYuan。

## 1. 现状能力盘点

已存在（模型/接口/页面）：

- 认证：登录、登出、刷新 Token（`/api/login`、`/api/logout`、`/api/auth/refresh`），`Session` 表含 `userAgent` / `ipHash` / `revokedAt`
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

| 档位 | 功能 | 说明 |
|------|------|------|
| P0 上线硬门槛 | 注册/登录/找回密码闭环 | 没有它无法对外开放 |
| P0 | 文档目录树 | 语雀最核心体验 |
| P0 | 真实图片/附件上传 | 编辑器完整性 |
| P0 | 全局搜索 | 内容多了必须能找回来 |
| P0 | 版本历史 UI + 回收站 | 数据安全与专业感 |
| P1 | 权限与分享闭环 | 协作能力 |
| P1 | 编辑器能力补齐 | 产品体验分水岭 |
| P1 | 个人设置 + 登录设备管理 | 替代假个人中心 |
| P1 | 标签、收藏接通真实 API | 内容组织 |
| P2 | 划词 AI / 文档问答 | 校招差异化亮点 |
| P2 | 导入导出 | 产品完整度 |
| P2 | 管理员后台扩展（用户/内容/审计/health） | 运维成熟度 |
| P2 | GitHub OAuth | 可选登录方式 |

## 3. P0 详细方案

### 3.1 账号闭环（对照：语雀、所有 SaaS）

新增：

- 页面：`app/register/page.tsx`、`app/forgot-password/page.tsx`、`app/reset-password/page.tsx`
- API：
  - `POST /api/auth/register`（用户名/邮箱 + 密码，Zod 校验，密码强度，bcrypt hash）
  - `POST /api/auth/forgot-password`（生成一次性重置 token，过期时间，邮件发送）
  - `POST /api/auth/reset-password`（校验 token，更新 `passwordHash`，清空 `passwordResetRequired`，撤销旧的 `Session`）
- 邮件：接入 Resend / Nodemailer SMTP，模板放 `src/server/mail/`（新增）
- 限流：登录、注册、找回密码接口均限流
- 登录页清理：删除微信/支付宝/Apple 占位入口；“忘记密码”链接指向真实页面
- 登录设备管理：
  - `GET /api/auth/sessions`：当前用户的 `Session` 列表（设备、IP hash、最近时间、是否当前设备）
  - `DELETE /api/auth/sessions/:id`：撤销指定会话（`revokedAt = now`）
  - UI：个人设置页“登录设备”区块

Schema 关注点：

- 现有 `User` 已有 `email`、`passwordResetRequired`、`enabled`，基本够用；可能需要 `PasswordResetToken` 表（tokenHash、userId、expiresAt、usedAt）。

### 3.2 文档目录树（对照：语雀）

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
- 删除：软删除（`deletedAt`），子文档处理策略需明确（全部软删或提升）
- UI：
  - `src/components/layout/Repository/components/RepoSide/` 改造为可展开/折叠/拖拽的目录树
  - 文档编辑器显示面包屑
  - 新建文档/子文档入口放在目录树节点悬浮操作中
- 约束：禁止把文档移动到自身或其后代下（循环检测）

### 3.3 真实图片/附件上传（对照：语雀、Notion、Blinko）

- 存储：Neon Object Storage（项目已装 `.agents/skills/neon-object-storage`）或 S3/R2
- 新增 API：
  - `POST /api/assets`（或预签名接口）：校验 MIME 白名单、大小上限（图片如 10MB，附件如 20MB）、用户配额
  - `GET /api/assets/:id`：按权限签名访问
  - `DELETE /api/assets/:id`：软删
- Schema：`Asset` / `MessageAsset` 已有；新增 `DocumentAsset`（documentId + assetId + position）或在文档 content JSON 中引用 `assetId`（需在渲染时换签名 URL）
- 编辑器：
  - 图片按钮 + 粘贴截图上传 + 拖拽上传
  - 上传进度/失败重试/占位图
  - 删除文档时清理孤儿资产（可延后）
- 替换 `HAUploadFileModal` 的占位提示为真实上传流程

### 3.4 全局搜索（对照：语雀 Cmd+K、Notion、Outline）

- 新增 `GET /api/search?q=&repositoryId=&type=&page=`
- 检索字段：`Document.title`、`contentText`、`summary`；结果返回高亮片段
- 索引方案（按成本从低到高）：
  1. PostgreSQL `pg_trgm` + GIN 索引（实现简单，中文友好度尚可）
  2. 或维护 `search_vector tsvector` 列 + GIN（需中文分词/`zhparser` 时才有意义）
- UI：
  - 顶栏搜索框 + `Cmd/Ctrl + K` 命令面板
  - 结果按知识库/时间分组，键盘上下选择，回车跳转
  - 权限过滤：只能搜到当前用户可访问的知识库/文档
- 验收：新建文档后 1 秒内可被搜索到；他人私有文档不会被搜索到

### 3.5 版本历史与回收站（对照：语雀）

版本历史：

- `DocumentRevision` 已存在（来自版本化自动保存分支），补齐查询/回滚接口：
  - `GET /api/documents/:id/revisions`（分页列表）
  - `GET /api/documents/:id/revisions/:version`（预览）
  - `POST /api/documents/:id/revisions/:version/restore`（回滚生成新版本）
- UI：编辑器顶栏「历史版本」抽屉，时间线、作者、预览、回滚
- 权限：仅 OWNER / EDITOR 可回滚；VIEWER 只读

回收站：

- `Document.deletedAt`、`Repository.deletedAt` 已有
- 新增：
  - `GET /api/trash`（已删文档/知识库）
  - `POST /api/trash/documents/:id/restore`
  - `POST /api/trash/repositories/:id/restore`
  - `DELETE /api/trash/...`（彻底删除，二次确认）
- UI：侧栏/设置页新增「回收站」，显示倒计时（30 天自动清理）
- 清理任务：每日删除 `deletedAt < now - 30d` 的记录

## 4. P1 详细方案

### 4.1 权限与协作闭环（对照：语雀团队知识库、Outline、Docmost）

- 成员管理 API：
  - `GET /api/repositories/:id/members`
  - `POST /api/repositories/:id/members`（按用户名/邮箱邀请，角色 OWNER/EDITOR/VIEWER）
  - `PATCH /api/repositories/:id/members/:userId`（改角色）
  - `DELETE /api/repositories/:id/members/:userId`（移除；不可移除最后一个 OWNER）
- UI：知识库设置 → 成员管理（搜索用户、邀请、改角色、移除）
- 权限矩阵文档化并测试：
  - OWNER：管理成员/删除知识库/全部文档
  - EDITOR：创建/编辑/删除文档、分享
  - VIEWER：只读
  - 非成员：只能访问 PUBLIC 知识库或有效分享链接
- 分享链接闭环：
  - `POST /api/documents/:id/share-links`（生成 token，返回一次明文 token/URL；可选 `expiresAt`、是否公开）
  - `GET /api/documents/:id/share-links`（列表，不含明文 token）
  - `DELETE /api/share-links/:id`（撤销）
  - `DocumentShareLink` 还可扩展 `passwordHash`、`viewCount`、`lastAccessedAt`（按需）
  - 公开页 `app/public-note/[token]` 校验过期/撤销/权限

### 4.2 编辑器能力补齐（对照：语雀、Notion、Blinko）

当前工具栏仅：撤销/重做、H1、粗体、斜体、删除线、列表、引用、代码块、分割线。

优先补充（按收益排序）：

1. H2–H6 标题选择
2. 表格
3. 链接
4. 图片/附件上传（依赖 3.3）
5. 任务列表（checkbox）
6. 代码块语言 + 语法高亮
7. 目录（TOC，`EditorOutline` 已有可复用）
8. Slash 命令菜单（输入 `/` 插入）
9. Markdown 快捷输入（TipTap 默认部分可用，需确认并演示）
10. 导出 Markdown / PDF（依赖 3.x 导出能力）

交互约定：

- 工具栏按钮有 `Tooltip`、active 态、键盘快捷键提示
- 保存状态明确：已保存 / 保存中 / 未保存 / 冲突 / 离线
- 自动保存与冲突提示（版本化分支已有基础）需在 UI 中呈现

### 4.3 个人中心与账号设置（对照：语雀）

将 `src/components/layout/PersonalCenter/index.tsx` 的硬编码页面替换为真实设置：

- 基本资料：昵称、头像（接上传）、简介、邮箱
- 安全设置：修改密码、登录设备管理、修改邮箱（可选）
- 我的内容：我的知识库、公开文档
- 个人主页公开视图（可选）

### 4.4 标签与收藏

标签：

- 新增 `Tag`、`DocumentTag`（或 `RepositoryTag`）模型
- `GET/POST /api/tags`，文档编辑器可添加/移除标签
- 知识库页支持按标签筛选
- 搜索支持按标签过滤

收藏：

- `DocumentFavorite` / `RepositoryFavorite` 已有模型
- 接通真实 API，替换 `EditorHeader` 中的 `useState(false)` 假收藏与 `console.log('like')`
- `/collect` 页面展示真实收藏列表

### 4.5 知识库设置

- 封面、简介、可见性（PRIVATE / UNLISTED / PUBLIC）编辑
- 删除知识库 → 回收站
- 成员管理入口
- 标签管理（可选）

## 5. P2 差异化与运维

### 5.1 AI 能力纵深（对照：语雀 AI、Notion AI）

- 划词操作：选中文本 → 润色 / 改写 / 总结 / 翻译 / 扩写（编辑器 bubble menu）
- 文档问答：基于当前文档 `contentText` 的摘要/问答
- 知识库问答（可选）：检索相关文档片段后再回答（RAG）
- 注意：只选 1–2 项做完整，并记录效果/延迟数据（可复用性能监控）

### 5.2 导入导出（对照：语雀）

- 已安装依赖：`mammoth`（Word）、`unpdf`（PDF）、`word-extractor`
- 导入：上传 `.md` / `.docx` / 可选 `.pdf` → 解析为文档内容
- 导出：Markdown / PDF（当前只有前端 HTML / TXT）
- 知识库整体导出（zip，P2 可选）

### 5.3 管理员后台扩展

- 用户管理：列表、禁用/启用（`User.enabled`）、设置角色（`User.role`）
- 内容管理：公开知识库/文档列表、下架
- 审计日志：扩展 `ActivityType` 覆盖登录、分享、权限变更、管理员操作
- 健康检查：`GET /api/health`（DB 连通性、版本、uptime）
- 性能监控：见 `02-admin-performance.md`

### 5.4 移动端与可访问性

- 核心页面（首页、知识库、编辑器、登录、管理后台）在 375px 宽度可用
- 键盘可操作、焦点可见、表单 label、图片 alt
- 参考 `addyosmani/agent-skills` 的 `/a11y` 与 `/webperf`

## 6. 明确不做 / 弱化

| 功能 | 决策 |
|------|------|
| 逛逛推荐 `ExploreArticle` | 删除入口或移出主导航，不与知识库主线竞争 |
| 社交关注 / 粉丝 | 删除（当前个人中心为硬编码） |
| 微信 / 支付宝 / Apple 登录 | 删除占位图标；只保留可选 GitHub OAuth |
| 实时多人协同（Yjs / CRDT / OT） | 不做，文档中明确写明边界 |
| 付费 / 企业版 / 审批流 | 不做 |
| 移动 App / 小程序 | 不做，仅保证响应式可用 |

## 7. Schema 增量汇总

| 表 / 字段 | 用途 |
|-----------|------|
| `Document.parentId`、`Document.sortOrder` | 目录树与排序 |
| `PasswordResetToken` | 找回密码 |
| `DocumentAsset`（或 content JSON 引用） | 文档附件 |
| `Tag`、`DocumentTag` | 标签 |
| `DocumentShareLink.passwordHash`、`viewCount`、`lastAccessedAt`（可选） | 分享治理 |
| `Comment`（若做评论） | 文档评论 |
| `Notification`（可选） | 站内通知 |

## 8. 验收标准

- [ ] 新用户可自助注册、登录、找回密码
- [ ] 知识库内可建多级文档目录并拖拽排序
- [ ] 编辑器可上传图片/附件并在文档中展示
- [ ] Cmd+K 可搜索标题与正文，且不会搜到无权内容
- [ ] 可查看历史版本并回滚；误删可从回收站恢复
- [ ] 成员权限与分享链接按矩阵生效并有测试
- [ ] 个人设置为真实数据，无硬编码
- [ ] AI 至少完成一个差异化场景（划词润色或文档问答）
- [ ] 所有新增 API 有 Zod 校验、鉴权与限流
