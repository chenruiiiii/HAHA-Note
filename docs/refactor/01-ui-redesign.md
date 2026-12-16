# 01 · UI 设计系统重构方案

> 目标：消除“学生作业感”，建立统一、克制、有层次的设计系统。
> 参考：Notion（极简三栏）、Linear（侧栏层级）、Blinko（AI 笔记卡片）、Karakeep（统一 token）、shadcn/ui（语义化色彩）、Docmost（导航灰度图标）。
>
> 阶段：token、外壳、核心页面和 WCAG 基础属于 P0；暗色模式与逐页精修属于 P2。最终决策见 `05-grilling-decisions.md`。

## 1. 现状诊断

| 问题 | 证据 |
|------|------|
| 主色三套并存 | `src/assets/styles/var.scss` 中 `$theme-color: #ff5500`，Tailwind `primary` 为 `#1890ff`，`global.scss` 中 `--primary-color: #1890ff` |
| 图标颜色随手指定 | `src/components/layout/SideBar/index.tsx` 中每个 iconfont 手写不同颜色（`#FBC91A` / `#49CA72` / `#4E30DC` / `#FF3A0C`） |
| 圆角/间距两套体系 | SCSS 有 `$border-radius-md/lg`，Tailwind 又定义了一套 `borderRadius`；组件内混用 `padding: 10px 15px` 与 Tailwind spacing |
| 侧栏导航状态错误 | `SideBar` 使用 `defaultSelectedKeys` / `defaultOpenKeys`，路由切换后高亮不跟随；`AI写作` 的 key 写成 `'/ai-chat-home"'`（多了引号） |
| 侧栏视觉过重 | 带 `box-shadow` 与边框，背景为 `#fafafa`，与主内容无层次对比 |
| 无暗色模式 | `tailwind.config.js` 中 `darkMode: 'class'` 被注释；`theme_config.ts` 仅 `defaultAlgorithm` |
| 无品牌字体 | `global.scss` 仅系统字体栈；`tailwind.config.js` 的 `fontFamily` 与 SCSS `$font-family` 重复维护 |
| 顶栏遗留代码 | `AIWritingHome/components/OuterHeader` 有被注释掉的积分/旧版入口；`AIWritingHome` 中 `isShowInput` 未使用 |
| 列表样式零散 | `DocItem` 等使用 `.f-sb` / `.f-left-3` 等旧工具类，样式散落在 SCSS，缺少统一卡片规范 |

## 2. 设计原则

1. **一个品牌主色 + 一套灰阶 + 语义色**：除成功/警告/错误外，不允许随手写彩色。
2. **用字重、间距、边框区分层级**，不用大面积背景色块。
3. **图标统一灰度**，选中态/悬停态才使用主色。
4. **所有组件从设计 token 取值**，禁止在组件内散落硬编码色值。
5. **克制动效**：hover 只做 `border-color` + `box-shadow` + 150ms 过渡。

## 3. 具体改动

### 3.1 统一设计 token（最高优先）

涉及文件：

- 新增 `src/design/tokens.ts`（唯一字面量来源）
- 新增 `scripts/generate-design-tokens.ts`（从 TS token 生成 SCSS 变量）
- `src/assets/styles/var.scss`
- `src/assets/styles/global.scss`
- `src/assets/styles/index.scss`
- `src/assets/styles/theme/theme_config.ts`
- `tailwind.config.js`

改法：

1. 在 `src/design/tokens.ts` 中集中定义品牌色、灰阶、语义色、间距、圆角、字体、阴影和动效时长。除该文件外，业务组件、SCSS、Tailwind 配置和 Ant Design 主题都不得再手写品牌色字面量。

```ts
export const colors = {
  brand: {
    primary: '#E85D3D',
    hover: '#D04A2C',
    soft: '#FDF2EE',
  },
  neutral: {
    50: '#FAFAFA',
    100: '#F5F5F5',
    200: '#E5E5E5',
    300: '#D4D4D4',
    400: '#A3A3A3',
    500: '#737373',
    600: '#525252',
    700: '#404040',
    800: '#262626',
    900: '#171717',
  },
  semantic: {
    success: '#22C55E',
    warning: '#F59E0B',
    danger: '#EF4444',
  },
} as const;
```

2. `scripts/generate-design-tokens.ts` 从 token 生成 `src/assets/styles/_tokens.generated.scss`，由 `global.scss` 导入并映射为 `:root` CSS 变量。生成文件只允许由脚本更新，禁止手工编辑：

```css
:root {
  --color-brand-primary: #E85D3D;
  --color-bg: #FAFAFA;
  --color-surface: #FFFFFF;
  --color-muted: #F5F5F5;
  --color-border: #E5E5E5;
  --color-text-primary: #171717;
  --color-text-secondary: #737373;
  --color-text-muted: #A3A3A3;
}
```

3. `tailwind.config.js` 删除现有自定义 `primary/success/...` 与重复的 `fontSize/spacing/borderRadius` 覆盖，只桥接 CSS 变量，不保存色值：

```js
theme: {
  extend: {
    colors: {
      primary: 'var(--color-brand-primary)',
      'primary-hover': 'var(--color-brand-hover)',
      'primary-soft': 'var(--color-brand-soft)',
      background: 'var(--color-bg)',
      surface: 'var(--color-surface)',
      muted: 'var(--color-muted)',
      border: 'var(--color-border)',
      'text-primary': 'var(--color-text-primary)',
      'text-secondary': 'var(--color-text-secondary)',
    },
  },
}
```

4. `theme_config.ts` 直接导入 `src/design/tokens.ts`，由同一份 token 生成 Ant Design `ThemeConfig`，不得再复制色值：

```ts
import { colors, radius } from '@/design/tokens';

const theme_config: ThemeConfig = {
  algorithm: theme.defaultAlgorithm, // 暗色模式阶段改为按状态切换
  token: {
    colorPrimary: colors.brand.primary,
    colorInfo: colors.brand.primary,
    colorBgBase: colors.neutral[50],
    colorTextBase: colors.neutral[900],
    borderRadius: radius.md,
  },
  components: {
    Menu: {
      itemSelectedColor: colors.brand.primary,
      itemSelectedBg: colors.brand.soft,
      itemBorderRadius: radius.md,
    },
  },
};
```

验收：全仓库检索品牌色和灰阶字面量时，只允许出现在 `src/design/tokens.ts`；生成文件只能由脚本生成。CSS、Tailwind、Ant Design 必须全部从同一 token 源派生。
### 3.2 侧栏重设计

涉及文件：

- `src/components/layout/SideBar/index.tsx`
- `src/components/layout/SideBar/style.scss`

改法（参考 Linear / Docmost）：

- 宽度固定 `240px`，桌面端可折叠为 `64px`（可选，P2）。
- 去掉 `box-shadow`，仅保留 `border-right: 1px solid var(--border)`，背景透明或纯白。
- 去掉所有 icon 上的内联 `style={{ color }}`，统一灰度；选中项使用 Antd Menu token 的主色。
- 菜单项使用 `selectedKeys` / `openKeys` 受控，修复路由切换后高亮：
  - `selectedKeys={[getSelectedKey()]}`
  - `openKeys` 由 `pathName` 推导（`/repo-detail/*` 时展开知识库）
- 修复 `AI写作` 的 key：`'/ai-chat-home"'` → `'/ai-chat-home'`。
- 底部增加用户区：头像 + 昵称 + 设置入口（参考 Notion 侧栏底部）。
- 管理员入口按角色条件渲染（详见 `02-admin-performance.md`）。

验收：进入任意路由后侧栏高亮正确；不再出现内联彩色 icon；无水平抖动。

### 3.3 文档列表与卡片

涉及文件：

- `src/components/layout/Start/components/DocItem/`、`DocList/`、`DocFiltering/`
- `src/components/layout/Repository/**`
- `src/components/common/HAEmpty/`、`HASkeleton/`、`HAError/`

改法（参考 Blinko / Karakeep）：

- 文档条目做成独立卡片：`rounded-lg` + `border border-[color:var(--border)]` + `bg-surface`。
- hover：`border-color: var(--primary)` + `shadow-sm` + `transition 150ms`，不再用背景色变化。
- 列表间距统一 `space-y-2`；卡片内边距 `px-4 py-3`。
- 标题 `text-[15px] font-medium text-text-primary`；元信息 `text-xs text-text-secondary`。
- 空状态使用统一 `HAEmpty`（图标 + 说明 + 主操作按钮），不要只显示一行“暂无数据”。
- 加载中统一用 `HASkeleton` 骨架屏，不整页转圈。

### 3.4 顶栏与页面标题

涉及文件：

- `src/components/layout/Start/components/HATitle/`
- `src/components/layout/AIWritingHome/components/OuterHeader/`
- `src/components/layout/Subtotal/`（确认路由定位，若为废弃页面一并清理）
- 新增/统一全局顶栏组件（建议 `src/components/layout/AppHeader/`）

改法（参考 Notion）：

- 顶栏固定高度 `56px`，左侧面包屑（`知识库 / 目录 / 文档标题`），右侧：搜索入口（后续接全局搜索）、用户头像下拉（设置/退出）。
- 删除 `OuterHeader` 中被注释的旧积分入口与无用代码；删除 `AIWritingHome` 中未使用的 `isShowInput`。
- 页面标题统一 `text-2xl font-semibold`，副标题 `text-sm text-text-secondary`。

### 3.5 字体

涉及文件：`app/layout.tsx`、`src/assets/styles/global.scss`、`tailwind.config.js`

改法：

- 使用 `next/font` 加载 Inter（拉丁）+ 中文系统字体兜底（PingFang SC / 微软雅黑 / Noto Sans SC）。
- 统一 `font-family` 仅在一处（Tailwind `fontFamily.sans` 引用 CSS 变量 `--font-sans`）。
- 正文字号 `14px`（应用内），正文行高 `1.65`；标题 20–24px。

### 3.6 暗色模式（P2）

涉及文件：`tailwind.config.js`、`theme_config.ts`、`app/layout.tsx`、新增 `ThemeProvider`

改法：

- 取消注释 `darkMode: 'class'`，在 `<html>` 上切换 `.dark`。
- Antd 使用 `theme.darkAlgorithm`，token 从 CSS 变量读取。
- 顶栏加明暗切换按钮，选择持久化到 `localStorage`。
- 先覆盖首页、编辑器、登录页、管理后台四个核心页面即可。

## 4. 文件改动清单

| 文件 | 操作 |
|------|------|
| `src/design/tokens.ts` | 新增唯一设计 token 字面量来源 |
| `scripts/generate-design-tokens.ts` | 生成 SCSS 变量，避免 CSS 与 TS 双源维护 |
| `src/assets/styles/var.scss` | 清理重复色彩/间距/圆角/阴影定义，改为消费生成变量 |
| `src/assets/styles/global.scss` | 导入生成变量并输出 CSS 变量，移除重复定义 |
| `src/assets/styles/index.scss` | 清理重复 reset 与历史遗留覆盖 |
| `src/assets/styles/theme/theme_config.ts` | 从 `tokens.ts` 派生 Ant Design token |
| `tailwind.config.js` | 颜色改为 CSS 变量桥接，不保存品牌色字面量 |
| `src/components/layout/SideBar/index.tsx` | 受控选中、条件管理员入口、去内联色、修 key |
| `src/components/layout/SideBar/style.scss` | 去阴影、边框化、底部用户区 |
| `src/components/layout/Start/components/DocItem/` | 卡片化 |
| `src/components/layout/AIWritingHome/components/OuterHeader/` | 清理遗留代码，接入统一顶栏 |
| `src/components/layout/Start/components/HATitle/` | 统一标题层级 |
| `app/layout.tsx` | 字体接入、主题 Provider |
| 新增 `src/components/layout/AppHeader/` | 全局顶栏（面包屑 + 搜索入口 + 用户菜单） |

## 5. 验收标准

- [ ] 暖灰背景、白色内容纸面、低对比边框和珊瑚橙 `#E85D3D` 在核心页面一致生效
- [ ] 主导航收敛为首页、知识库、AI 写作、收藏；搜索在顶栏；管理员入口独立
- [ ] 键盘可操作、可见 focus、表单 label、语义标题、对比度和 reduced-motion 基础项通过
- [ ] 全仓库只保留 `src/design/tokens.ts` 一处品牌色/灰阶字面量，其余层从 token 或 CSS 变量派生
- [ ] 侧栏、首页、编辑器、登录页视觉风格统一
- [ ] 路由切换侧栏高亮准确
- [ ] 所有列表页有空状态与骨架屏
- [ ] 顶栏无死链接、无注释遗留代码
- [ ] 移动端 375px 宽度下不破版（至少核心页面）
- [ ] `pnpm lint` / `pnpm typecheck` 通过
