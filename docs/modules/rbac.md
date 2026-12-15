# 模块：rbac（权限体系）

> 对应规格：[docs/10-权限系统规格.md](../10-权限系统规格.md) · 前端对接见规格 §9

## 一、数据模型

物理表名按模块加前缀（见 [ADR-004](../adr/ADR-004-表名模块前缀.md)）：`sys_` 系统管理、`biz_` 业务；
Prisma 模型名保持 PascalCase，通过 `@@map` 映射。

| 表 | Prisma 模型 | 说明 |
|---|---|---|
| `sys_org` | Organization | 部门树，自引用 `parentId`；`code` 唯一；删除受子节点与成员约束 |
| `sys_user` | User | 成员；`username` 唯一可空，与 `email` 同为登录标识；`isBuiltin` 保护 admin |
| `sys_role` | Role | 角色；`code` 唯一；`dataScope` 为数据范围（P1 仅存储）；`isBuiltin` 保护内置角色 |
| `sys_menu` | Permission | 权限/菜单树，单表四类节点：DIRECTORY / MENU / BUTTON / API |
| `sys_user_role` | UserRoleBinding | 成员-角色绑定（复合主键） |
| `sys_role_menu` | RolePermissionBinding | 角色-权限绑定（复合主键） |
| `biz_post` | Post | 业务示例：文章 |

### 决策 1：单表承载四类权限节点

菜单目录、页面路由、按钮、接口共用 `permissions` 表，仅以 `type` 区分。
理由：传统 SaaS（若依/禅道）的菜单管理页即权限树页；一棵树同时解决「导航渲染」「按钮显隐」「接口校验」三件事，避免菜单表与权限表双写同步。

约定：
- `BUTTON` 节点既用于前端显隐，也被后端接口校验（同一权限码）
- 只读接口单独声明 `API` 节点（无对应按钮）
- 权限码格式 `<模块>:<资源>:<动作>`，唯一约束保证不重复

### 决策 2：内置数据与口令来源

- 内置角色 `super_admin`（ALL）/ `default`（SELF），`isBuiltin=true` 不可删除
- 内置用户 `admin`，`isBuiltin=true` 不可删除/禁用
- 初始密码只从 `SUPER_ADMIN_INIT_PASSWORD` 读取，源码零口令字面量（`prisma/seed.spec.ts` 有断言守护）
- seed 可重复执行（全 upsert）；重跑会把内置/演示账号密码重置为环境变量值

### 内置权限树（24 节点）

```
系统管理 (DIRECTORY, /system)
├─ 用户管理 (MENU, system:user) → create / update / delete / assign / reset-password (BUTTON) + read (API)
├─ 角色管理 (MENU, system:role) → create / update / delete / assign (BUTTON) + read (API)
├─ 菜单管理 (MENU, system:menu) → create / update / delete (BUTTON) + read (API)
└─ 组织管理 (MENU, system:org)  → create / update / delete (BUTTON) + read (API)
```

## 二、四级权限控制

| 层级 | 载体 | 强制点 |
|---|---|---|
| 菜单 | `GET /auth/me/menus` 下发目录 + 页面树 | 后端按角色裁剪，含祖先补齐 |
| 页面 | MENU 节点的 `path` / `component` | 前端动态路由消费 |
| 按钮 | `GET /auth/me/profile` 的 `permissions[]` | 前端 `v-perm` 消费 |
| 接口 | `@RequirePerms('system:user:create')` | **后端 PermissionsGuard 强制** |

守卫链（`APP_GUARD` 顺序）：

```
JwtAuthGuard（验签 + 黑名单）
  → PermissionsGuard（@RequirePerms，AND/OR，super_admin 短路）
    → RolesGuard（粗粒度 UserRole，保留）
```

`@Public()` 路由跳过整链；`super_admin` 短路放行且不读取权限码。

## 三、API 清单（前缀 `/api/v1`）

### 认证
| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/auth/login` | `identifier` 接受用户名或邮箱 |
| POST | `/auth/refresh` | 刷新令牌（旧 refresh 一次性作废） |
| POST | `/auth/logout` | 拉黑 access + 吊销 refresh |
| GET | `/auth/me/profile` | `{ user, roles[], permissions[] }` |
| GET | `/auth/me/menus` | 目录 + 页面树 |

### 组织管理
| 方法 | 路径 | 权限码 |
|---|---|---|
| GET | `/system/orgs/tree` | `system:org:read` |
| POST | `/system/orgs` | `system:org:create` |
| PATCH | `/system/orgs/:id` | `system:org:update`（防环） |
| DELETE | `/system/orgs/:id` | `system:org:delete`（有子部门/成员 409） |

### 角色管理
| 方法 | 路径 | 权限码 |
|---|---|---|
| GET | `/system/roles` | `system:role:read`（分页 + q/status） |
| GET | `/system/roles/:id` | `system:role:read`（含 permissionIds、userCount） |
| POST | `/system/roles` | `system:role:create` |
| PATCH | `/system/roles/:id` | `system:role:update`（内置禁改 code/name） |
| DELETE | `/system/roles/:id` | `system:role:delete`（内置或有成员 409） |
| PUT | `/system/roles/:id/permissions` | `system:role:assign` |
| PUT | `/system/roles/:id/users` | `system:role:assign` |

### 菜单/权限树
| 方法 | 路径 | 权限码 |
|---|---|---|
| GET | `/system/menus/tree` | `system:menu:read`（含 BUTTON/API） |
| POST | `/system/menus` | `system:menu:create` |
| PATCH | `/system/menus/:id` | `system:menu:update`（防环；按钮/接口必须有码） |
| DELETE | `/system/menus/:id` | `system:menu:delete`（有子节点 409） |

### 成员管理
| 方法 | 路径 | 权限码 |
|---|---|---|
| GET | `/system/users` | `system:user:read`（分页 + q/orgId/isActive） |
| POST | `/system/users` | `system:user:create`（可同时分配角色） |
| PATCH | `/system/users/:id` | `system:user:update` |
| DELETE | `/system/users/:id` | `system:user:delete`（内置 409） |
| PUT | `/system/users/:id/roles` | `system:user:assign` |
| PATCH | `/system/users/:id/status` | `system:user:update`（内置不可禁用） |
| POST | `/system/users/:id/reset-password` | `system:user:reset-password` |

### 日志审计（只读）
| 方法 | 路径 | 权限码 |
|---|---|---|
| GET | `/system/logs` | `system:log:read`（分页 + module/action/actorId/targetType/targetId/success/from/to） |
| GET | `/system/logs/:id` | `system:log:read`（含脱敏 body / before / after） |

前端页面 `/system/log` 提供筛选、分页与快照详情；写日志由 `AuditInterceptor` 自动完成，读日志本身不计审计。

## 四、缓存与失效

```
perm:ver                          全局版本号（INCR 失效，O(1)）
perm:codes:v<ver>:user:<uid>      用户权限码（JSON string[]，TTL 1h）
perm:menus:v<ver>:user:<uid>      用户菜单树（JSON，TTL 1h）
```

失效触发点（任一发生即 `INCR perm:ver`）：角色 CRUD、权限树 CRUD、角色授权、成员角色变更、成员启停/删除。

因为键带版本前缀，旧键无需逐用户删除，靠 TTL 自然过期。版本号初始为 0，首次 INCR 得 1，不会与默认键撞车。

## 五、软删除与审计

### 软删除

`sys_org` / `sys_user` / `sys_role` / `sys_menu` / `biz_post` / `sys_user_role` / `sys_role_menu`
统一具备审计四件套：`createdAt`、`createdBy`、`deletedAt`、`deletedBy`。

- 删除接口 = `UPDATE` 写 `deletedAt` / `deletedBy`，行保留，可追溯
- `createdBy` 由 Prisma 扩展在 create 时自动注入（操作人 → `system`），显式传入优先
- Prisma 扩展对读操作自动附加 `deletedAt IS NULL`，业务代码无需过滤
- 对实体模型调用物理 `delete` 会被 `HardDeleteForbiddenError` 拦截
- `sys_user_role` / `sys_role_menu` 是纯关系，授权时物理替换（但记录授权人 `createdBy`）
- 已知约束：软删除行仍占唯一键（编码/邮箱/用户名不可立即复用）

详见 [ADR-005](../adr/ADR-005-软删除与审计日志.md)。

### 操作审计

所有写操作落 `log_oper`（`log_` 前缀为审计域）：

| 字段 | 说明 |
|---|---|
| module / action | 如 `system:user` / `create` |
| targetType / targetId | 实体与主键 |
| actorId / actorName / ip / userAgent | 操作人与来源 |
| body / before / after | 已脱敏（password 等 → `[REDACTED]`） |
| success / errorMessage / durationMs | 结果与耗时 |

- `@Audit({...})` 标注语义，`AuditInterceptor` 全局落库，失败也记录
- `AuditContext.set({ targetId, before, after })` 由服务层补全快照
- 读请求默认不记录；`AUDIT_LOG_READS=true` 可打开

## 六、迁移

| 迁移 | 内容 |
|---|---|
| `20261215031821_init` | users / posts 初始结构 |
| `20261215033000_rbac_org_role_permission` | 组织、角色、权限、绑定表；users 增加 username/orgId/isBuiltin |
| `20261215050500_table_prefix_sys_biz` | 表名加模块前缀：`sys_*` / `biz_*`（RENAME，保留数据；幂等） |
| `20261215054500_soft_delete_and_oper_log` | 五个实体新增 `deletedAt`/`deletedBy`；新增审计表 `log_oper` |

表名前缀约定见 [ADR-004](../adr/ADR-004-表名模块前缀.md)。注意 Prisma 的 `@unique` 生成的是**唯一索引**，
改名要用 `ALTER INDEX`；主键/外键用 `ALTER TABLE ... RENAME CONSTRAINT`。

非交互环境生成迁移（Prisma 7 已移除 `--from-url`）：

```bash
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script \
  > prisma/migrations/<timestamp>_<name>/migration.sql
npx prisma migrate deploy
```

## 七、验证证据

```bash
npm test        # 111 用例：seed 权限树、缓存语义、守卫 AND/OR、防环、内置保护、密码策略、软删除、审计
npm run build
npm run db:seed
```

端到端（2026-12-15，28 项全通过）：

- admin/admin123 用户名登录 → super_admin → 24 权限码 → 菜单树
- 新建 `auditor` 角色并只授予 `system:user:read` → 新成员登录后该接口 200、其余 403
- 无令牌 401；403 消息包含所需权限码
- 删除内置角色/用户、禁用内置用户、删除有成员部门 → 全部 409
- 收回角色权限后，在线用户下一次请求立即 403（无需重新登录）

## 八、后续（P2）

- `dataScope` 查询过滤落地（ALL / ORG_AND_CHILDREN / ORG_ONLY / SELF / CUSTOM）
- 操作审计日志（授权、重置密码、启停）
- 前端工程：动态路由 + `v-perm` 指令
- 登录失败锁定、密码过期策略