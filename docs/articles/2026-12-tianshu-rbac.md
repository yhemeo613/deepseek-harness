# NestJS 12 + Prisma 7 实战：一套可上生产的 RBAC 权限中台，和让 AI 稳定交付的工单流程

> 从空目录到 15 张工单全部验收通过：组织、成员、角色、菜单四类权限节点、软删除、操作审计、Monorepo 前后端契约。
> 文中所有数字与代码都来自可运行的仓库，踩过的坑也一并列出。

- 仓库：<https://github.com/yhemeo613/deepseek-harness>
- 技术栈：NestJS 12（ESM）· Prisma 7 · PostgreSQL · Redis · Zod 4 · Vue 3 + art-design-pro
- 结果：8 张表 / 42 个路由处理器 / 26 个权限节点 / 122 个单测 / 前后端一次 `pnpm build` 全绿

---

## 一、为什么要自己写一套权限中台

几乎每个中后台项目都会在第 2 个月遇到同一组问题：

1. 菜单写死在前端，加个页面要发版；
2. 按钮权限靠 `v-if="role === 'admin'"`，角色一多就失控；
3. 接口只做登录校验，越权全靠前端自觉；
4. 删除是真删，出事故无法追溯；
5. 谁改了权限、谁删了数据，没有审计。

所以我给自己定了一个验收标准：**前端只负责体验，权限边界必须在后端；所有写操作必须留痕；删除必须可追溯。**

这套系统后来被命名为「天枢」，同时用它验证另一件事：能不能用「工单驱动」的方式，让 AI 稳定地一次交付一个可验收的任务。

---

## 二、先定模型：一张表承载四类权限节点

传统做法是「菜单表 + 权限表 + 按钮表」，三张表同步是灾难。天枢选择单表：

```prisma
enum PermissionType {
  DIRECTORY // 目录
  MENU      // 页面
  BUTTON    // 按钮
  API       // 接口
}

model Permission {
  id        String         @id @default(cuid())
  parentId  String?
  type      PermissionType
  name      String
  code      String?        @unique  // system:user:create
  path      String?        // 前端路由（MENU）
  component String?        // 前端组件（MENU）
  sort      Int            @default(0)
  visible   Boolean        @default(true)
  status    EntityStatus   @default(ENABLED)
  parent    Permission?    @relation("PermTree", fields: [parentId], references: [id])
  children  Permission[]   @relation("PermTree")
  @@map("sys_menu")
}
```

一棵树同时解决三件事：

- **导航渲染**：只下发 `DIRECTORY` + `MENU`
- **按钮显隐**：下发 `code` 列表
- **接口校验**：后端按同一个 `code` 拦截

权限码统一为 `<模块>:<资源>:<动作>`，内置 26 个节点：

```
系统管理
├─ 用户管理 → create / update / delete / assign / reset-password + read(API)
├─ 角色管理 → create / update / delete / assign + read(API)
├─ 菜单管理 → create / update / delete + read(API)
├─ 组织管理 → create / update / delete + read(API)
└─ 日志审计 → read(API)
```

组织与成员、角色用两张绑定表连接：

```
sys_org（部门树） 1─n sys_user n─n sys_role n─n sys_menu
```

表名统一带模块前缀：`sys_` 系统域、`biz_` 业务域、`log_` 审计域。`@@map` 只改物理表名，Prisma 模型名与业务代码保持干净。

---

## 三、接口权限：一行装饰器，后端强制

全局守卫链：`JwtAuthGuard → PermissionsGuard → RolesGuard`。

```ts
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permCache: PermCacheService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const meta = this.reflector.getAllAndOverride<RequirePermsMeta>(PERMS_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!meta) return true; // 未声明仅需登录

    const user = ctx.switchToHttp().getRequest().user;
    if (!user) throw new UnauthorizedException('未认证');

    if (await this.permCache.isSuperAdmin(user.id)) return true; // 超管短路

    const granted = new Set(await this.permCache.getGrantedCodes(user.id));
    const ok = meta.mode === 'OR'
      ? meta.perms.some((p) => granted.has(p))
      : meta.perms.every((p) => granted.has(p));

    if (!ok) throw new ForbiddenException(`权限不足：需要 ${meta.perms.join(', ')}`);
    return true;
  }
}
```

控制器只需一行：

```ts
@Post()
@RequirePerms('system:user:create')
@Audit({ module: 'system:user', action: 'create', targetType: 'user' })
create(@Body(new ZodValidationPipe(createUserSchema)) dto: CreateUserDto) {
  return this.usersService.create(dto);
}
```

几个容易被忽略的细节：

- `super_admin` **短路放行且不查权限码**，避免超管因缓存脏数据被误拦；
- `@Public()` 路由不进守卫链，登录/健康检查不受影响；
- 未声明 `@RequirePerms` 的路由只要求登录，不回退到「角色名判断」——角色是粗粒度，权限码才是边界。

---

## 四、权限缓存：版本号比逐用户删键更靠谱

权限变更要「即时生效」，但逐用户删缓存既慢又容易漏。天枢用版本化键：

```
perm:ver                       全局版本号（INCR）
perm:codes:v<ver>:user:<uid>   用户权限码（TTL 1h）
perm:menus:v<ver>:user:<uid>   用户菜单树（TTL 1h）
```

任何角色/权限/绑定变更只做一件事：

```ts
async bumpVersion(): Promise<number> {
  return this.redis.client.incr('perm:ver'); // O(1)
}
```

旧键不需要删除，靠 TTL 自然过期。注意一个坑：**版本号初始值必须是 0**，否则第一次 `INCR` 得到 1，会与「键不存在时默认 1」撞车，导致第一次变更不失效。

实测：收回角色权限后，在线用户下一次请求立即 403，无需重新登录。

---

## 五、软删除：让「删除」变成一次 UPDATE

需求很直接：删除全部要软删除，且每张表都要有 `createdAt / createdBy / deletedAt / deletedBy`。

做法是 Prisma Client Extension：

```ts
export const withSoftDelete = Prisma.defineExtension({
  name: 'softDelete',
  query: {
    $allModels: {
      async $allOperations({ model, operation, args: params, query: execute }) {
        if (!SOFT_DELETE_MODELS.has(model)) return execute(params);

        if (operation === 'delete' || operation === 'deleteMany') {
          throw new HardDeleteForbiddenError(model); // 物理删除直接拒绝
        }

        if (READ_OPERATIONS.has(operation)) {
          params.where = { ...(params.where ?? {}), deletedAt: null }; // 读自动过滤
        }

        if (CREATE_OPERATIONS.has(operation)) {
          params.data = injectCreatedBy(params.data, AuditContext.actorId());
        }

        return execute(params);
      },
    },
  },
});
```

配套一个语义化助手：

```ts
export async function softDelete(delegate, id: string, actorId?: string) {
  return delegate.update({
    where: { id },
    data: { deletedAt: new Date(), deletedBy: actorId ?? AuditContext.actorId() ?? 'system' },
  });
}
```

这样业务代码完全不用写过滤条件，也无法「不小心」物理删除。

**必须知道的取舍**：软删除行仍占用唯一键。删掉 `role.code = auditor` 后，不能立刻用同编码新建（会 409）。
保留唯一约束的代价，换取「schema 不漂移 + 历史可追溯」；需要复用编码时走禁用状态，或管理员清理。

---

## 六、审计：AsyncLocalStorage + 全局拦截器

审计的难点不是存表，而是**拿到操作人、IP、请求链路和变更前后值**。这些只有 HTTP 上下文里有。

天枢用 `AsyncLocalStorage` 在请求内传递可变字段：

```ts
const storage = new AsyncLocalStorage<AuditFields>();

export const AuditContext = {
  run: (init, fn) => storage.run(init, fn),
  set: (patch) => Object.assign(storage.getStore() ?? {}, patch),
  actorId: () => storage.getStore()?.actorId,
};
```

拦截器在 ALS 上下文中执行处理器，结束后落库：

```ts
return new Observable((observer) => {
  AuditContext.run(fields, () => {
    next.handle().subscribe({
      next: (v) => observer.next(v),
      error: (e) => { void this.persist(request, fields, startedAt, e); observer.error(e); },
      complete: () => { void this.persist(request, fields, startedAt, null); observer.complete(); },
    });
  });
});
```

服务层在关键节点补快照：

```ts
const before = await this.findOrThrow(id);
// ...更新逻辑
AuditContext.set({ targetId: id, before, after: updated });
```

落库前统一脱敏：`password / passwordHash / newPassword / refreshToken / token / authorization / cookie` → `[REDACTED]`，超长字符串截断。

三条工程约束：

1. **失败也记录**：创建冲突 409、登录失败 401 都会进表；
2. **写日志失败不影响业务**：`try/catch` + 告警；
3. **读请求默认不审计**：`AUDIT_LOG_READS=true` 才打开，避免日志爆炸。

最终查询接口 `GET /system/logs` 支持模块/动作/操作人/成功状态/时间范围过滤，前端有一个带 JSON 快照抽屉的日志审计页，右上角通知中心也复用这份数据。

---

## 七、前后端契约：一处定义，两端消费

Monorepo 结构：

```
apps/server      NestJS 12
apps/web         art-design-pro（Vue 3）
packages/contracts  纯 TS 类型，前后端共享
```

后端事实源是 Zod schema，前端通过 `@harness/contracts` 拿到同一份类型：

```ts
export interface ApiResponse<T = unknown> {
  code: number;      // 0 成功；失败等于 HTTP 状态码
  message: string;
  data: T;
  errors: unknown[] | Record<string, unknown> | null;
  requestId: string | null;
  timestamp: string;
}

export interface PageResult<T> {
  items: T[];
  meta: { page: number; size: number; total: number; totalPages: number; hasNext: boolean };
}
```

Axios 封装严格按契约实现，最关键的是这几点：

```ts
// 1) 只认 code === 0
if (body.code === 0) return response;
throw new HttpError(body.message, body.code, { data: body.errors });

// 2) Bearer 头
config.headers.set('Authorization', `Bearer ${accessToken}`);

// 3) 401 单飞刷新 + 重放
if (status === 401 && !config._retried) {
  const refreshed = await refreshAccessToken(); // 并发只发一次
  if (refreshed) return axiosInstance.request({ ...config, _retried: true });
  forceLogout();
}
```

页面级权限用 `meta.permissions`，按钮级用 `v-auth`，两者都消费 `/auth/me/profile` 返回的权限码；
后端 403 仍是最终边界。

---

## 八、踩坑清单（都是真金白银）

### 1. NestJS 12 是 ESM-only

`@nestjs/common` 的 `package.json` 里 `"type": "module"`。这意味着：

- 工程必须 `"type": "module"`，所有相对导入带 `.js` 后缀；
- Prisma 客户端生成要用 `moduleFormat = "esm"`；
- Jest 需要 `node --experimental-vm-modules` + ts-jest `useESM`；
- ESM 下 `jest` 不是全局变量，要 `import { jest } from '@jest/globals'`。

### 2. Prisma 7 移除 schema 内的 `url`

```prisma
datasource db {
  provider = "postgresql"
  // url = env("DATABASE_URL")  ← 不再支持
}
```

连接串移到 `prisma.config.ts`，运行时用 driver adapter：

```ts
new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
```

### 3. Prisma 的 `@unique` 生成的是索引，不是约束

重命名表时，`ALTER TABLE ... RENAME CONSTRAINT` 会报 42704，因为唯一键在 `pg_indexes` 里。
正确姿势：主键/外键用 `RENAME CONSTRAINT`，唯一索引用 `ALTER INDEX`。并且 Prisma 无法识别「重命名」，
`migrate diff` 会生成 DROP+CREATE（丢数据），这类变更必须手写幂等迁移。

### 4. Element Plus 版本漂移会打断类型检查

模板声明 `^2.11.2`，实际解析到 2.14.9，新版表单泛型让模板组件出现十几个 `TS2322/TS2769`。
锁定 `2.11.2` 后一次通过。**UI 库在 monorepo 里建议锁精确版本。**

### 5. Redis 版本号初值

`INCR` 一个不存在的键返回 1。如果代码里「键不存在默认 1」，第一次失效会静默失败。
把默认值定为 0，问题消失。

### 6. 中文请求在 Windows 终端

`curl` 在 Git Bash 发送中文可能按 GBK 编码，导致写库乱码。验证接口时改用 Node `fetch` 或前端调用。

---

## 九、让 AI 稳定交付：天枢工单流程

技术选型之外，这个项目真正想验证的是**交付方式**。每个能力都是一张工单：

```json
{
  "id": "P1-105",
  "title": "实现角色管理 API：CRUD、权限/成员分配与内置角色保护",
  "status": "done",
  "dependsOn": ["P1-103"],
  "scope": { "allow": ["src/system/roles/**"], "deny": ["prisma/**", ".env"] },
  "acceptance": [
    "PUT /roles/:id/permissions 全量替换并触发 perm:ver 失效",
    "DELETE 内置角色 → 409",
    "路由权限码标注齐全，无码 403"
  ],
  "verify": ["npm test", "npm run build"],
  "history": [{ "status": "backlog" }, { "status": "done" }]
}
```

约束很硬：

- 粒度：0.5–2 人日、≤ 8 文件、≤ 400 行、单模块、3–8 条验收
- 验收必须可证伪：测试名 / 接口返回 / 页面状态
- 验证命令必须可直接执行
- 状态机：`backlog → ready → in_progress → verify → review → done`，同一失败修 2 次后必须 `blocked`

执行循环固定为：领单 → 写测试 → 最小实现 → 门禁跑绿 → 回写文档 → 标记 done。
15 张工单全部走完，没有一次「凭感觉完成」。

带来的直接收益：每次对话都有明确边界，评审只需要看 diff 和证据；代价是前期要写规格和验收，但这部分成本远低于返工。

---

## 十、结果与路线

当前状态：

- 8 张表、5 个迁移、42 个路由处理器、26 个权限节点
- 122 个单测（16 套件），覆盖守卫、缓存、软删除、审计、密码策略、防环等
- E2E 实测：登录 → 建角色 → 授权 → 建成员 → 越权 403 → 收回权限即时生效
- 前端仅保留有接口支撑的页面：概览、成员、角色、菜单、组织、日志审计、个人中心

下一步（欢迎一起玩）：

- `dataScope` 数据范围落地（本部门/本部门及以下/仅本人）
- 软删除回收站与物理清理流程
- 把 `board.mjs` / `gate.mjs` 接进 CI，做机器强制门禁
- 前端 Playwright e2e 与 Zod ↔ contracts 一致性测试
- 多租户隔离

---

## 结语

这套东西没有炫技：所有设计都在回答三个朴素问题——**权限边界在哪、删除后能不能查、出了问题能不能追溯**。

如果你的项目也在「角色判断散落各地」和「真删丢数据」之间挣扎，可以直接拿去改。
仓库是公开的，README 里有完整的架构、接口契约和 15 张工单记录：

👉 <https://github.com/yhemeo613/deepseek-harness>

如果这篇文章对你有帮助，欢迎 star；也欢迎在评论区聊聊你们线上权限系统踩过的坑。