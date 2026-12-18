# 02 · 性能监控管理员化方案（实施进度）

> 状态：**部分完成**（`fix/admin-performance-entry`）。本文档保留最初方案与验收清单，已完成项见 `06-delivery-log.md`。
>
> 目标：性能指标不再对普通用户公开展示，只保留管理员入口；面板从“调试仪表盘”收敛为“运维指标面板”。  
> 参考：`addyosmani/web-quality-skills` 的 Core Web Vitals 阈值与审计方法；语雀/企业后台的权限分层与运维入口。
>
> 最终决策以 `05-grilling-decisions.md` 为准：性能数据只对管理员开放，客户端使用 `web-vitals`，指标必须显示样本可信度。

## 0. 实施状态（2026-12-17）

本功能分支 `fix/admin-performance-entry` 已完成“管理员专属入口 + 管理员性能面板”（OpenSpec 5.1 / 5.7 / 5.8 / 5.9）：

- 已实现：数据库实时角色校验的 `requireAdmin`、`GET /api/performance` 的 401/403 + `Cache-Control: private, no-store`、`/admin/performance` 的 SSR 守卫、侧栏 ADMIN 专属分组、管理员面板（概览指标卡、P75、预算阈值评级、样本可信度、最后更新时间、筛选、折叠诊断区、403/401/空数据独立状态）、时间窗口上限 720h、补全测试。
- 未在本功能范围、仍未勾选：`POST /api/performance` 的独立登录鉴权、遥测契约校验和限流（5.2/5.3）、`web-vitals` 替换（5.4）、PostgreSQL 聚合 SQL（5.6）、`/api/health` 与 30 天清理任务（5.11）。后续按 OpenSpec 功能点分支继续。
- 2026-12-18 补充：Cookie 认证的全局同源/CSRF 保护已由 `fix/csrf-same-origin` 落地（见 [07-security-baseline.md](./07-security-baseline.md)）；但 `POST /api/performance` 仍缺业务层 `requireUser` 校验（5.2）及遥测限流/字段契约校验（5.3），因此 5.2/5.3 继续保持未勾选。
