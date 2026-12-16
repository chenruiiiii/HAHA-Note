# 质量门禁基线

> 记录日期：2026-12-16
> 分支：`fix/quality-gates`
> 基线提交：`1a1dee2`
> 记录原则：只记录命令、状态、文件路径和错误类型，不记录任何环境变量值、连接串、密钥或用户数据。

## 1. 命令结果

| 命令 | 结果 | 关键信息 |
| --- | --- | --- |
| `pnpm lint` | 失败 | 55 个问题：19 errors / 36 warnings |
| `pnpm typecheck` | 失败 | 2 个 TypeScript 错误；另因缓存文件写入权限失败 |
| `pnpm test` | 失败 | 3/69 个用例失败；12 个测试文件通过，1 个失败 |
| `pnpm build` | 失败 | Prisma Client 生成成功；Next.js 构建在写入 `.next/trace` 时遇到 `EPERM` |
| `pnpm db:validate` | 未执行 | 留待环境与门禁修复后验证 |

## 2. 失败明细

### ESLint

主要错误文件：

- `app/public-note/[id]/public-note-content.tsx`
- `app/repo-detail/[repoId]/[fileId]/page.tsx`
- `src/components/common/HAEditor/index.tsx`
- `src/components/common/Portal/index.tsx`
- `src/hooks/common/useTapEditor.ts`
- `src/hooks/layer/useDocsDetail.ts`
- `src/hooks/layer/useRepoDetail.ts`
- `src/hooks/layer/useSideBar.ts`
- `src/lib/mongodb.ts`
- `src/scripts/seed-collections.ts`
- `src/utils/empty.tsx`
- `tailwind.config.js`

主要规则类型：

- `react-hooks/set-state-in-effect`
- `react-hooks/rules-of-hooks`
- `@typescript-eslint/no-explicit-any`
- `prefer-const`
- `@typescript-eslint/no-require-imports`
- 多个未使用导入或变量 warning

### TypeScript

- `scripts/migrate-core.test.ts` 的 repository mock 缺少 `findFirst`
- `scripts/migrate-core.test.ts` 的 message mock 缺少 `upsert`
- `tsconfig.tsbuildinfo` 写入仓库根目录时出现 `EPERM`

### Vitest

失败文件：`scripts/migrate-core.test.ts`

失败原因：

- `db.repository.findFirst is not a function`
- `db.message.upsert is not a function`

其余 66 个用例通过。

### Build

- `prisma generate` 成功
- `next build` 在 `EPERM: operation not permitted, open '.next/trace'` 处终止
- 该问题属于构建缓存写入/环境权限问题，不能作为生产构建通过证据

## 3. 基线结论

当前分支不满足“可复制、可构建、可交付”的最低工程条件。后续必须在不关闭全局规则、不使用大范围 `any` 或 `@ts-ignore` 的前提下修复门禁，并在 CI 中使用 disposable PostgreSQL 重新验证。
