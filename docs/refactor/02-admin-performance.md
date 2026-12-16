# 02 · 性能监控管理员化方案

> 目标：性能指标不再对普通用户公开展示，只保留管理员入口；面板从“调试仪表盘”收敛为“运维指标面板”。  
> 参考：`addyosmani/web-quality-skills` 的 Core Web Vitals 阈值与审计方法；语雀/企业后台的权限分层与运维入口。
>
> 最终决策以 `05-grilling-decisions.md` 为准：性能数据只对管理员开放，客户端使用 `web-vitals`，指标必须显示样本可信度。

## 1. 现状问题

| 层 | 现状 | 问题 |
|----|------|------|
| 入口 | `src/components/layout/SideBar/index.tsx` 的 `ITEMS_UP` 固定渲染 `<Link href="/performance">性能检测</Link>` | 所有登录用户可见 |
| 路由 | `app/(home)/performance/page.tsx` 直接渲染 `<PerformanceDashboard />` | 无角色守卫，任意登录用户可访问 |
| API | `app/api/performance/route.ts` 的 `GET` 无任何 `requireUser` / 管理员校验 | 任意知道 URL 可读取性能数据 |
| 角色能力 | Prisma `User.role`（`USER` / `ADMIN`）、`SessionUser.role` 已存在；`requireUser(request)` 会返回 `role` | 没有 `requireAdmin` 封装，能力未使用 |
| 面板内容 | `PerformanceDashboard` 直接展示 summary 表与原始事件表，含 release / network / device 多维筛选 | 面向开发者调试，不像管理后台；无样本量、更新时间、数据可信度提示 |
| 数据治理 | `src/lib/performance` 定义 `PERFORMANCE_RETENTION_SECONDS = 30 天`，但无清理调用点 | 数据会无限增长 |
| 上报防护 | `POST /api/performance` 有 8KB body 限制与 Zod 校验 | 缺少限流，存在被刷写风险 |

## 2. 目标架构

```text
普通用户
  └─ 无性能入口；直接访问 /admin/performance 或 GET /api/performance → 403 / 重定向

管理员（role === 'ADMIN'）
  └─ 侧栏「管理后台 / 性能监控」→ /admin/performance
        ├─ SSR 校验 role
        └─ GET /api/performance（requireAdmin）
              └─ 聚合指标（P75、成功率、样本量、更新时间）

浏览器 RUM 上报（公开）
  └─ POST /api/performance（限流 + Zod 校验 + 采样）→ PerformanceEvent
        └─ 定时清理任务（> 30 天）
```

## 3. 具体改动

### 3.1 新增 `requireAdmin`

新增文件：`src/server/dal/require-admin.ts`

思路：基于现有 `requireUser(request)` 包装，返回 `SessionUser`，非管理员时返回统一的 403 响应（或抛出可被路由捕获的 `HttpError`，与现有 DAL 错误风格保持一致）。

```ts
import { requireUser } from './require-user';

export async function requireAdmin(request: Request) {
  const user = await requireUser(request);
  if (user.role !== 'ADMIN') {
    throw new ForbiddenError('Admin access required');
  }
  return user;
}
```

要求：

- 错误响应体与项目现有 API 约定一致（`{ code, message, data }`）。
- `requireAdmin` 必须以数据库当前 `role` 和 `enabled` 为准，不能只信旧 JWT；补单元测试覆盖管理员通过、普通用户 403、未登录 401 和降权后的旧 token。

### 3.2 API 鉴权

文件：`app/api/performance/route.ts`

- `GET`：入口先调用 `requireAdmin(request)`，非管理员返回 403；其余逻辑不变。
- `POST`：维持公开上报，但增加限流：
  - 按 IP hash 或 session 维度限流（例如每 IP 每分钟 60 条）；
  - 使用 PostgreSQL 固定窗口限流：新增 `RateLimitBucket` 表，以 `key + windowStart` 唯一键原子 upsert 计数，并定时清理过期窗口；保留 `RateLimiter` 适配器接口，未来规模扩大时可替换为 Redis/Upstash。
  - 保留 8KB 请求体限制与 Zod schema 校验。
  - 新增 `web-vitals` 依赖，统一采集 LCP、INP、CLS；生产环境按 `NEXT_PUBLIC_RUM_SAMPLE_RATE` 采样，并在事件中记录 release/environment。不得手写 PerformanceObserver 作为主采集方案。

### 3.3 路由迁移与 SSR 守卫

- 删除 `app/(home)/performance/page.tsx`。
- 新增 `app/admin/performance/page.tsx`（独立管理员路由组，不与普通用户 `(home)` 混用）：

```tsx
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/server/auth/session-service';
import PerformanceDashboard from '@/components/layout/PerformanceDashboard';

export default async function AdminPerformancePage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  if (user.role !== 'ADMIN') redirect('/');
  return <PerformanceDashboard />;
}
```

- 数据请求失败（401/403）时，面板显示无权限提示并引导返回首页，不暴露内部错误。
- 从 `(home)` 布局中移除 `/performance` 相关跳转。

### 3.4 侧栏按角色渲染

文件：`src/components/layout/SideBar/index.tsx`

- 将 `ITEMS_UP` 从模块级常量改为根据当前用户动态生成。
- 管理员额外渲染分组「管理后台」：

```ts
...(user?.role === 'ADMIN'
  ? [getItem(<Link href="/admin/performance">性能监控</Link>, '/admin/performance', <MonitorOutlined />)]
  : [])
```

- 同步修复 `'/ai-chat-home"'` 的引号 bug 与 `defaultSelectedKeys` 问题（与 `01-ui-redesign.md` 联动）。
- 用户信息从 Redux / session 获取；若当前 SideBar 尚未消费用户角色，应在 `(home)` 布局层获取并注入。

### 3.5 面板指标精简

文件：`src/components/layout/PerformanceDashboard/index.tsx`、`style.module.scss`

参考 `addyosmani/web-quality-skills` 的阈值标准，改为顶部指标卡 + 折叠调试区：

**保留的核心指标（有决策意义）：**

| 指标 | 阈值（参考） | 说明 |
|------|-------------|------|
| LCP P75 | ≤ 2.5s | 首屏主内容 |
| INP P75 | ≤ 200ms | 交互响应 |
| CLS P75 | ≤ 0.1 | 视觉稳定 |
| AI 首 token P75 | 产品自定义 | 对话体验 |
| AI 总耗时 P75 | 产品自定义 | 端到端 |
| API 成功率 | ≥ 99% | 稳定性 |
| 样本量 | — | 可信度参考 |
| 更新时间 | — | 数据新鲜度 |

**展示规范：**

- 顶部指标卡：大数字 + 状态色（good / needs-improvement / poor，沿用现有 `RATING_COLOR` 语义）+ 小字阈值。
- 样本量分级：`<20` 标为探索性，`20–99` 标为低置信度，`100+` 才标为可信；任何低样本值都不得表述为可靠。
- 顶部显示查询时间范围与最后更新时间。
- 保留按时间范围（24h / 7d / 30d）、路由、设备的筛选；`network`、`release` 移入「高级筛选」或折叠区。
- **移除主视图的原始事件明细表**；如需排障，放入「调试数据」折叠面板，仅管理员可展开。
- 空数据时显示「所选时间范围内暂无性能样本」，而不是空表格。

### 3.6 数据清理

`PERFORMANCE_RETENTION_SECONDS` 已定义 30 天但无调用点。

改法（二选一）：

- Vercel Cron：新增 `vercel.json` 的 `crons`，每 24h 调用受保护的清理接口（仅允许 cron secret / 管理员）；
- 或无 cron 平台时，在应用启动后的首次请求里做惰性清理，或提供 `scripts/cleanup-performance.ts` 并写入部署文档。

清理逻辑：删除 `receivedAt < now - 30d` 的 `PerformanceEvent`，并记录结构化日志（清理条数、耗时）。

### 3.7 面板信息架构建议

```text
/admin/performance
├─ 页头：性能监控  [24h | 7d | 30d]  [刷新]  最后更新：xx:xx
├─ 指标卡：LCP P75 / INP P75 / CLS P75 / AI 首 token / API 成功率 / 样本量
├─ 告警条（如有）：样本不足 / 某指标 poor
├─ 趋势图（ECharts 已安装）：按时间聚合
└─ 折叠区「高级筛选」「调试数据（原始事件）」「采样与保留说明」
```

## 4. 文件改动清单

| 文件 | 操作 |
|------|------|
| `src/server/dal/require-admin.ts` | 新增管理员鉴权 helper + 测试 |
| `app/api/performance/route.ts` | `GET` 加 `requireAdmin`；`POST` 加限流 |
| `app/(home)/performance/page.tsx` | 删除 |
| `app/admin/performance/page.tsx` | 新增（SSR 角色守卫） |
| `src/components/layout/SideBar/index.tsx` | 按 `role === 'ADMIN'` 渲染入口 |
| `src/components/layout/PerformanceDashboard/index.tsx` | 指标卡化、去原始表、可信度提示 |
| `src/components/layout/PerformanceDashboard/style.module.scss` | 管理后台风格样式 |
| `src/lib/performance/*` | 清理任务、`web-vitals` 上报与采样配置 |
| `src/server/rate-limit/*`、`prisma/schema.prisma` | PostgreSQL 固定窗口限流与清理任务 |
| `package.json` | 新增 `web-vitals` 依赖 |
| `docs/performance-monitor.md` | 同步更新管理员入口与运维说明 |

## 5. 验收标准

- [ ] 普通用户侧栏看不到性能入口
- [ ] 普通用户直接访问 `/admin/performance` 被重定向，`GET /api/performance` 返回 403
- [ ] 未登录访问 API 返回 401
- [ ] 管理员可查看面板，指标包含 P75、成功率、样本量、更新时间
- [ ] 原始事件表不再默认暴露
- [ ] 样本不足 / 空数据有明确提示
- [ ] `POST /api/performance` 有频率限制与字段校验
- [ ] 30 天数据清理任务有明确调度配置
- [ ] 相关测试通过
