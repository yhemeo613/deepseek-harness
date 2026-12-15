# deepseek-harness

Monorepo：**NestJS RBAC 后端 + art-design-pro 前端 + 共享契约**。

```
.
├─ apps/
│  ├─ server/        Nest 12 + Prisma 7 + PostgreSQL + Redis + Zod（端口 3000）
│  └─ web/           art-design-pro（Vue 3 + Vite + Element Plus，端口 3006）
├─ packages/
│  └─ contracts/     前后端共享接口契约（响应包络 / 分页 / 领域 DTO）
├─ agent/            天枢工单
├─ docs/             规格 / 模块文档 / ADR
├─ pnpm-workspace.yaml
└─ package.json      工作区根：统一脚本
```

## 技术栈

| 端 | 选型 |
|---|---|
| 后端 | Nest 12（ESM）+ Prisma 7 + PostgreSQL + Redis + Zod + JWT 双令牌 + pino |
| 前端 | art-design-pro（Vue 3 + Vite 7 + Element Plus 2.11 + Pinia） |
| 契约 | `packages/contracts`，前后端同一份 TypeScript 类型 |

## 快速开始

```bash
# 1. 安装（pnpm workspaces，一次装全仓）
pnpm install

# 2. 基础设施（或使用已有 PG/Redis）
pnpm docker:up

# 3. 后端环境变量
#    apps/server/.env 中设置 DATABASE_URL / REDIS_URL / SUPER_ADMIN_INIT_PASSWORD

# 4. 建表 + 种子
pnpm db:deploy
pnpm db:seed

# 5. 启动
pnpm dev:server   # http://localhost:3000/api/v1（Swagger: /docs）
pnpm dev:web      # http://localhost:3006
```

默认超级管理员：`admin` / 见 `apps/server/.env` 中 `SUPER_ADMIN_INIT_PASSWORD`（本地默认 admin123）。

## 常用脚本（根目录）

```bash
pnpm dev            # 并行启动 server + web
pnpm dev:server     # 仅后端（nest start --watch）
pnpm dev:web        # 仅前端（vite）
pnpm build          # contracts + server + web 全量构建
pnpm build:server
pnpm build:web
pnpm test           # 后端 117 用例
pnpm db:generate    # prisma generate
pnpm db:migrate     # prisma migrate dev
pnpm db:deploy      # prisma migrate deploy
pnpm db:seed        # 种子数据（可重复执行）
```

## 接口契约（前后端共识）

- 统一包络：`{ code, message, data, errors, requestId, timestamp }`，`code === 0` 成功
- 分页：`{ items, meta: { page, size, total, totalPages, hasNext } }`
- 鉴权：`Authorization: Bearer <accessToken>`；401 时前端用 refreshToken 单飞刷新并重放
- 错误：HTTP 状态码 + 包络 `message`，校验明细在 `errors`
- 类型定义唯一事实源：`packages/contracts/src/index.ts`

详见 [ADR-006](docs/adr/ADR-006-前后端Monorepo与契约.md)。

## 前端页面（仅保留有后端接口支撑的页面）

| 页面 | 路由 | 后端接口 | 权限码 |
|---|---|---|---|
| 系统概览 | `/dashboard/index` | `/health`、`/health/ready`、`/auth/me/profile` | 登录即可 |
| 成员管理 | `/system/user` | `/system/users` | `system:user:*` |
| 角色管理 | `/system/role` | `/system/roles` | `system:role:*` |
| 菜单权限 | `/system/menu` | `/system/menus` | `system:menu:*` |
| 组织架构 | `/system/org` | `/system/orgs` | `system:org:*` |
| 日志审计 | `/system/log` | `/system/logs` | `system:log:read` |
| 个人中心 | `/profile/index`（隐藏路由，右上角菜单进入） | `/auth/me/profile`、`PATCH /users/:id` | 登录即可 |
| 登录 | `/auth/login` | `/auth/login`、`/auth/refresh` | 公开 |

已删除无后端支撑的模板页面：文章、示例、模板、组件演示、结果页、安全设置、内嵌页、注册、找回密码、
用户中心、嵌套菜单、三套演示看板。

### 前端权限

- 页面级：`meta.permissions`（如 `system:user:read`），由 `MenuProcessor` 按 `/auth/me/profile` 的权限码过滤
- 按钮级：`v-auth="'system:user:create'"`，读取同一份权限码
- 后端仍是最终边界：无权限接口返回 403

### 通知中心

顶栏铃铛展示最近 10 条审计记录（数据源 `/system/logs`，需要 `system:log:read`）：

- 未读 = 上次「全部已读」之后的新记录，已读时间存 localStorage
- 失败记录标红并统计数量；点击条目跳转「日志审计」页
- 无权限用户铃铛无红点，面板提示缺少权限

## 文档

- 后端模块与 RBAC：[apps/server/README.md](apps/server/README.md)、[docs/modules/rbac.md](docs/modules/rbac.md)
- 权限规格：[docs/10-权限系统规格.md](docs/10-权限系统规格.md)
- 架构决策：[docs/adr/](docs/adr/)
  - ADR-004 表名模块前缀
  - ADR-005 软删除与审计日志
  - ADR-006 前后端 Monorepo 与契约