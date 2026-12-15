# deepseek-harness

NestJS 生产级架构底座：**Nest 12 + PostgreSQL + Prisma 7 + Redis + Zod**，内置一套传统 SaaS 的 RBAC 权限体系（组织 / 成员 / 角色 / 权限 / 菜单）。

## 技术栈

| 层 | 选型 | 说明 |
|---|---|---|
| 运行时 | Node ≥ 20（开发用 22） | Nest 12 为 ESM-only，工程统一 ESM |
| 框架 | NestJS 12 | 全局守卫/过滤器/拦截器/管道 |
| 数据库 | PostgreSQL 17 | |
| ORM | Prisma 7 + `@prisma/adapter-pg` | driver-adapter 模式，无 Rust 引擎 |
| 缓存 | Redis + ioredis 6 | 令牌白名单/黑名单、权限缓存、用户缓存 |
| 校验 | Zod 4 | 环境变量、请求 DTO、Swagger 文档三处同源 |
| 认证 | JWT 双令牌 | access 短效 + refresh 白名单旋转 |
| 日志 | pino（nestjs-pino） | 请求链路 ID、敏感字段脱敏 |
| 文档 | Swagger | `z.toJSONSchema` 直接生成 DTO 结构 |
| 测试 | Jest 30 + ts-jest（ESM） | 94 用例 |

## 快速开始

```bash
# 1. 依赖（postinstall 自动 prisma generate）
npm install

# 2. 环境变量
cp .env.example .env
# 设置 SUPER_ADMIN_INIT_PASSWORD（本地可 admin123，生产必须强口令）

# 3. 基础设施（或使用已有 PG/Redis）
docker compose up -d

# 4. 建表 + 种子
npx prisma migrate deploy
npm run db:seed

# 5. 启动
npm run start:dev
```

- API：`http://localhost:3000/api/v1`
- Swagger：`http://localhost:3000/docs`
- 健康检查：`/api/v1/health`（存活）、`/api/v1/health/ready`（DB + Redis）

默认超级管理员：**admin / `SUPER_ADMIN_INIT_PASSWORD`**（本地 `.env` 设为 `admin123`）。
首次登录后请立即修改密码。

## 权限体系

```
sys_org（部门树）
      │ 1:n
      ▼
  sys_user ──n:n── sys_role ──n:n── sys_menu（DIRECTORY/MENU/BUTTON/API 单表四类节点）
```

表名按模块加前缀：`sys_` 系统管理、`biz_` 业务；Prisma 模型名不受影响（`@@map` 映射），
约定见 [ADR-004](docs/adr/ADR-004-表名模块前缀.md)。

四级控制：

| 层级 | 下发/强制 |
|---|---|
| 菜单 | `GET /auth/me/menus` 返回目录 + 页面树 |
| 页面 | MENU 节点的 `path`/`component` 供前端动态路由 |
| 按钮 | `GET /auth/me/profile` 返回 `permissions[]` |
| 接口 | `@RequirePerms('system:user:create')` + 全局 PermissionsGuard |

权威说明： [docs/10-权限系统规格.md](docs/10-权限系统规格.md) · [docs/modules/rbac.md](docs/modules/rbac.md)

### 内置权限码示例

```
system:user:read / create / update / delete / assign / reset-password
system:role:read / create / update / delete / assign
system:menu:read / create / update / delete
system:org:read / create / update / delete
```

## 目录结构

```
src/
├─ common/            统一响应包络、异常过滤器、Zod 管道、守卫、装饰器、权限缓存
│   ├─ audit/         审计上下文 / 拦截器 / 脱敏 / 落库服务
│   └─ prisma/        软删除扩展（读过滤 + 物理删除拦截）
├─ config/            Zod 环境变量校验（fail-fast）
├─ prisma/            PrismaService（driver adapter）
├─ redis/             RedisService
├─ auth/              双令牌认证、profile/menus 下发
├─ users/             个人资料（/users/me）
├─ posts/             示例业务模块（公开/私有路由）
├─ system/            RBAC 管理端
│   ├─ orgs/          组织架构
│   ├─ roles/         角色与授权
│   ├─ menus/         菜单/权限树
│   └─ users/         成员管理
├─ health/            存活/就绪探针
└─ generated/prisma/  Prisma 生成物（不入库）

prisma/                schema · migrations · seed（含 24 节点权限树）
agent/tasks/           天枢工单（P1-101 ~ P1-107）
docs/                  规格、模块文档、ADR
```

## 脚本

```bash
npm run start:dev        # 开发（watch）
npm run build            # 构建到 dist/
npm test                 # 单元测试（ESM 模式）
npm run db:seed          # 种子数据（可重复执行）
npm run prisma:migrate   # 开发迁移
npm run prisma:deploy    # 生产迁移
npm run docker:up        # PG + Redis
```

## 安全约定

- 环境变量启动即校验，生产禁止占位密钥、双令牌密钥必须不同
- 密钥/口令不落源码：`SUPER_ADMIN_INIT_PASSWORD` 只从环境变量读取，seed 测试有断言守护
- 接口权限后端强制，前端显隐只是体验
- 内置用户/角色不可删除、不可禁用；部门删除受子节点与成员约束
- 权限变更通过 `perm:ver` 版本号 O(1) 失效，在线用户即时生效
- 日志脱敏：`authorization`、`password`、`refreshToken`

## 软删除与审计

- **软删除**：全部业务表具备审计四件套 `createdAt / createdBy / deletedAt / deletedBy`；
  删除即写 `deletedAt`、`deletedBy`；读操作由 Prisma 扩展自动过滤；物理 `delete` 被拦截并抛
  `HardDeleteForbiddenError`；`createdBy` 在创建时自动注入操作人。关联表是纯关系，保留物理删除
  （仍记录授权人）。详见 [ADR-005](docs/adr/ADR-005-软删除与审计日志.md)
- **操作审计**：所有写操作（含失败）落 `log_oper`，记录模块/动作/操作人/IP/UA/请求体/
  前后快照/耗时；敏感字段自动 `[REDACTED]`；`@Audit` 标注语义，`AuditContext` 补全快照。
  `AUDIT_LOG_READS=true` 可同时审计读请求
- 已知取舍：软删除行仍占用唯一键（编码/邮箱/用户名不可立即复用）