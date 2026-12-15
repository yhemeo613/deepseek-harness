# 天枢（TianShu）· RBAC 权限中台

> 一套可按天枢工单驱动、从零跑通的 SaaS 权限中台：**组织架构 → 成员 → 角色 → 权限（目录/页面/按钮/接口）**，
> 内置软删除、操作审计、JWT 双令牌与前后端共享契约。
>
> 仓库：<https://github.com/yhemeo613/deepseek-harness>

---

## 目录

- [一、系统是什么](#一系统是什么)
- [二、能力清单](#二能力清单)
- [三、架构总览](#三架构总览)
- [四、技术栈](#四技术栈)
- [五、快速开始](#五快速开始)
- [六、权限模型](#六权限模型)
- [七、接口契约](#七接口契约)
- [八、天枢研发流程](#八天枢研发流程)
- [九、如何开发一个新模块](#九如何开发一个新模块)
- [十、质量与安全](#十质量与安全)
- [十一、部署](#十一部署)
- [十二、已完成工单](#十二已完成工单)
- [十三、文档索引](#十三文档索引)
- [十四、路线图](#十四路线图)

---

## 一、系统是什么

天枢是一套**传统 SaaS 权限中台**，同时是一套**可复用的研发流程示范**。

- **产品视角**：给企业后台提供组织、成员、角色、菜单权限、操作审计五件套；
- **工程视角**：Monorepo（后端 + 前端 + 契约），一套命令完成安装、建库、种子、启动、测试、构建；
- **流程视角**：每个能力都以「天枢工单」为单位交付，工单带验收标准、验证命令、变更范围与状态流转记录。

适用场景：中后台系统起步、SaaS 多租户权限骨架、需要审计与软删除合规能力的内部系统。

## 二、能力清单

| 能力 | 说明 |
|---|---|
| 组织架构 | 多级部门树，移动防环；有子部门或在职成员时禁止删除 |
| 成员管理 | 用户名/邮箱双登录标识；创建、编辑、分配角色、启停、重置密码、删除 |
| 角色管理 | 角色 CRUD、权限授权、成员分配；内置角色不可删改编码/名称 |
| 权限/菜单 | **单表四类节点**：目录 DIRECTORY / 页面 MENU / 按钮 BUTTON / 接口 API |
| 四级权限 | 菜单下发、页面路由、按钮显隐、接口强制校验（后端 403 兜底） |
| 超管 | 内置 `admin`，启动短路 + 全量授权；不可删除、不可禁用 |
| 软删除 | 全部业务表 `deletedAt/deletedBy`；读自动过滤；物理删除被拦截 |
| 审计四件套 | `createdAt / createdBy / deletedAt / deletedBy` 全表覆盖 |
| 操作审计 | 所有写操作（含失败）落 `log_oper`，记录操作人/IP/UA/请求/前后快照/耗时 |
| 日志审计页 | 多条件检索 + 详情快照抽屉；通知中心复用该接口 |
| 认证 | JWT 双令牌（access 15min / refresh 7d），refresh 旋转 + 白名单，登出拉黑 |
| 缓存 | Redis 版本化权限缓存（`perm:ver` O(1) 失效）、refresh 白名单、用户缓存 |
| 可观测 | pino 结构化日志 + 请求链路 ID；`/health`、`/health/ready` 探针 |

## 三、架构总览

```
┌─────────────────────────────── 浏览器 ───────────────────────────────┐
│  art-design-pro (Vue 3 + Element Plus + Pinia)                      │
│  登录 / 概览 / 成员 / 角色 / 菜单 / 组织 / 日志审计 / 个人中心       │
└───────────────▲─────────────────────────────────────────────────────┘
                │ /api/v1（Vite 代理开发期）
┌───────────────┴─────────────────────────────────────────────────────┐
│  NestJS 12 (ESM)                                                    │
│  JwtAuthGuard → PermissionsGuard(@RequirePerms) → RolesGuard        │
│  AuditInterceptor（AsyncLocalStorage）→ log_oper                    │
│  统一响应包络 / 全局异常过滤器 / Zod 校验管道                        │
└───────┬──────────────────────────────┬──────────────────────────────┘
        │ Prisma 7 (driver adapter)    │ ioredis
   ┌────▼────┐                    ┌────▼────┐
   │PostgreSQL│                    │  Redis  │
   │ 8 张表   │                    │ 令牌/权限│
   └─────────┘                    └─────────┘
```

前后端通过 `packages/contracts` 共享 TypeScript 契约，响应包络、分页、领域 DTO 单点维护。

## 四、技术栈

| 层 | 选型 | 说明 |
|---|---|---|
| 运行时 | Node ≥ 20.19（开发用 22） | Nest 12 为 ESM-only，工程统一 ESM |
| 后端 | NestJS 12 | 全局守卫 / 过滤器 / 拦截器 / Zod 管道 |
| ORM | Prisma 7 + `@prisma/adapter-pg` | driver-adapter 模式，无 Rust 引擎 |
| 数据库 | PostgreSQL 17 | 8 张表，5 个迁移 |
| 缓存 | Redis + ioredis 6 | 令牌白名单/黑名单、权限缓存、用户缓存 |
| 校验 | Zod 4 | 环境变量 / 请求 DTO / Swagger 三处同源 |
| 日志 | pino（nestjs-pino） | 链路 ID、敏感字段脱敏 |
| 前端 | art-design-pro | Vue 3 + Vite 7 + Element Plus 2.11 + Pinia |
| 契约 | `@harness/contracts` | 前后端共用类型，Vite alias + tsconfig paths |
| 包管理 | pnpm workspaces | 单一 lock，一次安装 |
| 测试 | Jest 30 + ts-jest（ESM） | 16 套件 / **122 用例** |

## 五、快速开始

### 前置

- Node ≥ 20.19、pnpm ≥ 10、Docker（可选，用于本地 PG/Redis）

### 步骤

```bash
# 1. 安装（全仓一次）
pnpm install

# 2. 基础设施（已有 PG/Redis 可跳过）
pnpm docker:up

# 3. 配置后端环境变量
#    cp apps/server/.env.example apps/server/.env
#    必填：DATABASE_URL / REDIS_URL / JWT_ACCESS_SECRET / JWT_REFRESH_SECRET
#         SUPER_ADMIN_INIT_PASSWORD（本地可用 admin123，生产必须强口令）

# 4. 建库 + 种子（56 个权限节点、8 个内置角色、4 个部门、3 个演示账号）
pnpm db:deploy
pnpm db:seed

# 5. 启动
pnpm dev:server   # http://localhost:3000/api/v1   Swagger: /docs
pnpm dev:web      # http://localhost:3006
```

默认超级管理员：`admin` / `apps/server/.env` 中的 `SUPER_ADMIN_INIT_PASSWORD`。

### 常用命令

```bash
pnpm dev            # 并行启动前后端
pnpm build          # contracts + server + web 全量构建
pnpm test           # 后端 122 用例
pnpm db:generate    # prisma generate
pnpm db:migrate     # 开发迁移
pnpm db:deploy      # 生产迁移
pnpm db:seed        # 种子（幂等，会复活内置数据并失效权限缓存）
```

## 六、权限模型

### 数据模型（8 张表）

| 表 | 说明 |
|---|---|
| `sys_org` | 部门树（自引用 parentId），code 唯一 |
| `sys_user` | 成员；username/email 双标识；isBuiltin 保护 admin |
| `sys_role` | 角色；code 唯一；dataScope 预留数据范围；isBuiltin 保护内置角色 |
| `sys_menu` | 权限树：DIRECTORY / MENU / BUTTON / API 单表四类节点 |
| `sys_user_role` | 成员-角色绑定（物理替换） |
| `sys_role_menu` | 角色-权限绑定（物理替换） |
| `biz_post` | 业务示例（文章），展示独立业务域前缀 |
| `log_oper` | 操作审计日志（不参与软删除） |

表名规则：`sys_` 系统域、`biz_` 业务域、`log_` 审计域（见 ADR-004）。

### 四级权限

| 层级 | 载体 | 强制点 |
|---|---|---|
| 菜单 | `GET /auth/me/menus` 下发目录 + 页面树 | 后端按角色裁剪 + 祖先补齐 |
| 页面 | MENU 节点 `path` / `component` | 前端 `meta.permissions` 过滤路由 |
| 按钮 | `GET /auth/me/profile` 的 `permissions[]` | 前端 `v-auth` 指令 |
| 接口 | `@RequirePerms('system:user:create')` | **后端 PermissionsGuard 强制 403** |

守卫链：`JwtAuthGuard → PermissionsGuard → RolesGuard`；`@Public()` 跳过整链；`super_admin` 短路放行。

### 内置权限树（26 节点）

```
系统管理 (DIRECTORY)
├─ 用户管理 (MENU)   → create / update / delete / assign / reset-password + read(API)
├─ 角色管理 (MENU)   → create / update / delete / assign + read(API)
├─ 菜单管理 (MENU)   → create / update / delete + read(API)
├─ 组织管理 (MENU)   → create / update / delete + read(API)
└─ 日志审计 (MENU)   → read(API)
```

权限码格式：`<模块>:<资源>:<动作>`，如 `system:user:create`。

## 七、接口契约

前后端唯一事实源：`packages/contracts/src/index.ts`。

### 响应包络

```json
{
  "code": 0,
  "message": "ok",
  "data": {},
  "errors": null,
  "requestId": "uuid",
  "timestamp": "2026-12-15T00:00:00.000Z"
}
```

- `code === 0` 成功；失败时 `code` 等于 HTTP 状态码
- 校验失败：`errors = [{ path, message, code }]`
- 分页：`data = { items, meta: { page, size, total, totalPages, hasNext } }`
- 鉴权：`Authorization: Bearer <accessToken>`

### 前端请求层

`apps/web/src/utils/http/index.ts` 严格按契约实现：

| 行为 | 约定 |
|---|---|
| 成功 | 仅认 `code === 0`，直接返回 `data` |
| 失败 | 抛 `HttpError(message, code, { data: errors })` |
| 401 | refreshToken **单飞**刷新，成功重放原请求；失败清登录态 |
| 防循环 | 请求标记 `_retried` |
| 提示 | 默认弹 `message`，可用 `showErrorMessage: false` 关闭 |

### 主要接口（42 个路由处理器）

```
POST   /auth/login | /auth/refresh | /auth/logout
GET    /auth/me/profile | /auth/me/menus
GET    /users/me            PATCH /users/:id
GET    /system/orgs/tree    POST /system/orgs    PATCH/DELETE /system/orgs/:id
GET    /system/roles        POST /system/roles   PATCH/DELETE /system/roles/:id
PUT    /system/roles/:id/permissions | /system/roles/:id/users
GET    /system/menus/tree   POST /system/menus   PATCH/DELETE /system/menus/:id
GET    /system/users        POST /system/users   PATCH/DELETE /system/users/:id
PUT    /system/users/:id/roles
PATCH  /system/users/:id/status
POST   /system/users/:id/reset-password
GET    /system/logs         GET /system/logs/:id
GET    /health              GET /health/ready
```

## 八、天枢研发流程

天枢流程的目标：**把「Agent 或人觉得做完了」替换为「工单验收 + 可观察证据」**。
本仓库的每个能力都以工单交付，工单存放在 `agent/tasks/<id>.json`。

### 8.1 角色

| 角色 | 职责 |
|---|---|
| orchestrator | 选单、排序、合并、控制 WIP=1；写状态流转 |
| planner | 写规格与拆单；回写模块文档与 CHANGELOG |
| builder | 按验收标准实现；禁止改验收、禁止越界、禁止跳过测试 |
| verifier | 跑验证命令与端到端，产出证据 |
| reviewer | 评审 diff、边界、安全与文档一致性 |

### 8.2 工单协议

```json
{
  "id": "P1-105",
  "title": "实现角色管理 API：CRUD、权限/成员分配与内置角色保护",
  "phase": "P1",
  "module": "rbac",
  "status": "done",
  "priority": 2,
  "dependsOn": ["P1-103"],
  "specRefs": ["docs/10-权限系统规格.md#5-api设计"],
  "scope": { "allow": ["src/system/roles/**"], "deny": ["prisma/**", ".env"] },
  "acceptance": ["…可观察的验收…", "…边界或降级行为…", "…文档或迁移回写…"],
  "verify": ["npm test", "npm run build"],
  "estimate": "1d",
  "owner": "orchestrator-main",
  "claimedAt": "…", "completedAt": "…",
  "history": [{ "status": "backlog", "at": "…" }, { "status": "done", "at": "…" }]
}
```

关键约束：

- **粒度红线**：0.5–2 人日、≤ 8 文件、≤ 400 行 diff、单模块、3–8 条验收
- **验收必须可证伪**：测试名 / 接口返回 / 页面状态，不写「功能正常」
- **验证命令必须可直接执行**：且不能写 `gate --task` 自身（避免递归）
- **边界可执行**：`scope.allow/deny` 明确允许与禁止路径
- **依赖与高风险审批**：新增依赖、schema/迁移、CI/infra 需人工批准并记录 `approvals`

### 8.3 状态机

```
backlog → ready → in_progress → verify → review → done
                       ↑            │        │
                       ├────────────┘        │
                       ├─────────────────────┘
                       └──→ blocked → ready   （同一失败修 2 次后必须 blocked）
```

每次流转写入 `history`；`claimedAt`/`completedAt` 由 orchestrator 维护。

### 8.4 一次任务的标准循环

```
/status → /next → 写失败测试 → 最小实现 → 门禁快跑 → 提交
        → /verify（全量门禁）→ /review → /sync-docs
        → squash 合并 → push（人类批准）→ done → 下一个
```

本仓库的执行方式：

1. 读规格与工单 → 2. 领单（in_progress + owner + claimedAt）→ 3. 实现并补测试
→ 4. `pnpm test` / `pnpm build` / 端到端脚本 → 5. 回写文档（模块文档 + ADR）
→ 6. 工单置 done 并补 `history`。

> 说明：天枢流程的 `board.mjs` / `gate.mjs`（看板校验、范围/密钥门禁）在参考仓库 Z_TianShu 中，
> 本仓库做了**协议级落地**：工单字段、粒度红线、状态机、验收与证据齐全，门禁以 `pnpm test` /
> `pnpm build` / E2E 脚本作为可执行证据。如需机器强制，可把脚本迁入后接入 CI。

### 8.5 目录规范

```
agent/tasks/         工单（唯一进度事实源）
docs/10-权限系统规格.md   规格（验收依据）
docs/modules/rbac.md     模块现状（DoD 要求回写）
docs/adr/               架构决策记录（ADR-004/005/006）
apps/server             后端
apps/web                前端
packages/contracts      前后端契约
```

## 九、如何开发一个新模块

以「新增一个带权限的后台模块」为例，端到端清单：

**1）契约先行**
- `packages/contracts/src/index.ts` 增加 DTO 类型（请求/响应/分页）
- 后端 Zod schema 与契约字段保持一一对应

**2）后端**
1. `prisma/schema.prisma` 加模型（表名带 `sys_`/`biz_` 前缀，含审计四件套）
2. `prisma migrate diff` 生成迁移 → `migrate deploy`（禁止手写 DROP/CREATE）
3. `src/system/<module>/`：dto（Zod）→ service（业务与保护规则）→ controller（`@RequirePerms` + `@Audit`）→ module
4. 在 `system.module.ts` 注册
5. `prisma/seed.ts` 增加 MENU + BUTTON/API 权限节点

**3）前端**
1. `api/system-manage.ts`：加请求函数（类型来自 `@/types/api/contract`）
2. `router/modules/system.ts`：加路由，`meta.permissions` 填页面权限码
3. `views/system/<module>/index.vue`：列表/表单/操作按钮（`v-auth` 填按钮权限码）
4. 需要的话加通知/详情等复用组件

**4）验证**
- 单元测试：service 的保护规则（409/404/400）、缓存失效
- 构建：`pnpm build`
- 端到端：登录 → 创建 → 列表 → 删除 → 403/409 断言
- 文档：`docs/modules/rbac.md` 接口表 + README 页面表

## 十、质量与安全

### 软删除

- `sys_org / sys_user / sys_role / sys_menu / biz_post` 删除即写 `deletedAt/deletedBy`
- Prisma 扩展对读操作自动附加 `deletedAt IS NULL`
- 对这些模型物理 `delete` 抛 `HardDeleteForbiddenError`
- 关联表为纯关系，物理替换但记录授权人
- 取舍：软删除行仍占唯一键（编码/邮箱/用户名不可立即复用）

### 审计

- 写操作（含失败）落 `log_oper`：模块/动作/目标/操作人/IP/UA/请求/脱敏 body/前后快照/耗时
- 敏感字段（password/token/authorization…）→ `[REDACTED]`；写日志失败不影响业务
- 读请求默认不审计，`AUDIT_LOG_READS=true` 可开

### 认证与缓存

- access/refresh 使用不同密钥；refresh 白名单 + 旋转；登出拉黑 access jti
- 权限缓存键带版本号：角色/权限/绑定变更 `INCR perm:ver`，在线用户即时生效（O(1)）

### 测试

```bash
pnpm test    # 16 套件 / 122 用例
```

覆盖：环境变量校验、分页工具、Zod→OpenAPI、认证双令牌与禁用分支、权限缓存版本化、守卫
AND/OR/短路、组织防环与删除保护、角色内置保护与授权、菜单节点约束、成员密码策略与内置保护、
软删除语义、审计脱敏与上下文、日志查询过滤。

## 十一、部署

### Docker

```bash
# 基础设施
docker compose up -d

# 后端镜像（构建上下文 apps/server）
docker build -t tianshu-server apps/server
docker run -d --env-file apps/server/.env -p 3000:3000 tianshu-server

# 前端
pnpm --filter @harness/web build   # 产物 apps/web/dist
```

- 生产必须：`NODE_ENV=production`、`LOG_PRETTY=false`、强随机 JWT 密钥、修改超管初始密码
- 反向代理建议：`/api` → 后端 3000，`/` → 前端静态资源

## 十二、已完成工单

| 工单 | 标题 | 状态 |
|---|---|---|
| P1-101 | 权限数据模型：组织/角色/权限树/绑定表与种子 | done |
| P1-102 | identifier 登录 + me/profile + me/menus + 权限缓存 | done |
| P1-103 | RequirePerms + PermissionsGuard + 版本化失效 | done |
| P1-104 | 组织管理 API（防环、删除保护） | done |
| P1-105 | 角色管理 API（授权、内置保护） | done |
| P1-106 | 菜单/权限树管理 API（四类节点） | done |
| P1-107 | 成员管理 API（角色/启停/重置密码） | done |
| P1-108 | 表名模块前缀 `sys_` / `biz_` | done |
| P1-109 | 软删除：读过滤 + 物理删除拦截 | done |
| P1-110 | 操作审计：log_oper + 拦截器 + 脱敏 | done |
| P1-111 | 审计四件套：createdBy 等全表补齐 | done |
| P2-201 | Monorepo 改造与前端契约对齐 | done |
| P2-202 | 日志审计查询接口 + 前端页面 | done |
| P2-203 | 通知中心接入审计数据 / 概览精简 | done |
| P2-204 | 个人中心页面 + 用户菜单调整 | done |
| P3-401 | 文档平台数据模型：空间/目录/文档/blob/版本/变更/资产 | done |
| P3-402 | 内容寻址 BlobStore：S3(MinIO) / 本地磁盘双实现 | done |
| P3-403 | 空间与目录树 API（空目录、移动重命名、路径重算） | done |
| P3-404 | 文档 CRUD、保存即版本、`baseVersionId` 乐观锁 | done |
| P3-405 | 富文本编辑器与新建/编辑前端 | done |
| P3-406 | 版本对比：HTML/docx/pdf 块级差异与缓存 | done |
| P3-407 | 变更流与删除追溯 | done |
| P3-408 | 回收站：软删除、恢复、确认清空、到期清理 | done |
| P3-409 | docs 权限种子、空间成员、下载审计 | done |
| P3-410 | 前端空间/目录树/详情/变更流/回收站整合 | done |
| P3-411 | 旧代码清理与数据对账 | done |
| P3-419 | MinIO 图片上传：内容寻址与权限读取 | done |
| P3-412 | 全文检索：标题+正文+历史版本，带命中版本/落后版数 | done |
| P3-415 | 规则版变更摘要：changeStat + 活动流/版本侧栏展示 | done |
| P3-413 | 评论、订阅与站内通知（未读角标/全部已读） | done |
| P3-414 | 文件上传 + xlsx/pptx 预览与 sheet/slide 对比 | done |
| P3-416 | 评审流：提交 → 通过/驳回 + 活动记录 | done |
| P3-417 | 对比导出 Word/PDF（中文字体、导出审计） | done |
| P3-418 | 管理端：统计/清理任务/功能开关 | done |

## 十三、文档索引

| 文档 | 内容 |
|---|---|
| [docs/10-权限系统规格.md](docs/10-权限系统规格.md) | 权限系统完整规格（验收依据） |
| [docs/20-文档版本管理系统PRD.md](docs/20-文档版本管理系统PRD.md) | 内部文档平台 PRD v1.0（自建存储/版本、前端页面、后端流程、架构与逻辑图） |
| [docs/modules/rbac.md](docs/modules/rbac.md) | 模块现状、API 清单、软删除与审计实现 |
| [docs/modules/docs.md](docs/modules/docs.md) | 文档平台：数据模型、版本语义、存储、空间/目录 API 与并行工单边界 |
| [docs/adr/ADR-004](docs/adr/ADR-004-表名模块前缀.md) | 表名模块前缀规范 |
| [docs/adr/ADR-005](docs/adr/ADR-005-软删除与审计日志.md) | 软删除与操作审计决策 |
| [docs/adr/ADR-006](docs/adr/ADR-006-前后端Monorepo与契约.md) | Monorepo 与接口契约 |
| [apps/server/README.md](apps/server/README.md) | 后端细节 |
| [docs/articles/2026-12-tianshu-rbac.md](docs/articles/2026-12-tianshu-rbac.md) | 掘金实战长文：设计取舍与踩坑清单 |
| [agent/tasks/](agent/tasks/) | 全部天枢工单 |

## 十四、路线图

- [ ] 数据范围 `dataScope` 落地（ALL / ORG_AND_CHILDREN / ORG_ONLY / SELF / CUSTOM）
- [ ] 日志回收站与软删除数据恢复/物理清理流程
- [ ] 登录失败锁定、密码过期与强制定期改密
- [ ] 把 Z_TianShu 的 `board.mjs` / `gate.mjs` 接入 CI，实现机器强制门禁
- [ ] 前端 e2e（Playwright）与契约一致性测试（Zod ↔ contracts）
- [ ] 多租户（tenantId）与数据隔离

---

**License**：暂未指定。若需开源复用，建议补充 MIT 或 Apache-2.0。