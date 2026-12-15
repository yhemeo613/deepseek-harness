# ADR-006：前后端 Monorepo 与接口契约

- 状态：已采纳（2026-12-15）
- 决策者：用户直接指令（Monorepo 改造；axios 封装必须符合前后端共识契约）

## 一、目录结构

```
apps/server   NestJS 后端（ESM）
apps/web      art-design-pro 前端（Vue 3 + Vite + Element Plus）
packages/contracts  共享契约（纯 TypeScript 类型）
```

包管理器：**pnpm workspaces**（根 `pnpm-workspace.yaml`），单一 lock 文件、一次安装。
后端 `package.json` 更名为 `@harness/server`，前端为 `@harness/web`，契约包 `@harness/contracts`。

### 为什么用 workspace 而不是各自独立仓库

- 契约类型单点维护：改一处，前后端同时感知
- 统一脚本：`pnpm dev` / `pnpm build` / `pnpm test` 在根执行
- 依赖去重：Vue / Element Plus / TypeScript 只装一份

### 契约包为什么不编译

`packages/contracts` 导出 `.ts` 源码，前端通过 Vite alias 与 tsconfig paths 直接消费；
后端保持 Zod DTO 作为运行时校验事实源，二者字段必须一致（后续可加类型一致性测试）。
不在后端 import 该包，避免 Node ESM 运行 TS 源码的问题。

## 二、接口契约

### 响应包络

```json
{ "code": 0, "message": "ok", "data": {}, "errors": null, "requestId": "...", "timestamp": "..." }
```

- `code === 0` 成功；失败时 `code` 等于 HTTP 状态码
- 校验失败：`errors` 为 `[{ path, message, code }]`
- 分页：`data = { items, meta: { page, size, total, totalPages, hasNext } }`

### Axios 封装约定（apps/web/src/utils/http）

| 关注点 | 约定 |
|---|---|
| 基础路径 | `VITE_API_URL=/api/v1`，开发经 Vite 代理转发到 `http://localhost:3000` |
| 鉴权头 | 自动附加 `Authorization: Bearer <accessToken>` |
| 成功判定 | 仅当 `code === 0`；返回 `data`，调用方拿到的即业务数据 |
| 失败 | 抛 `HttpError(message, code, { data: errors })`，由业务层 catch |
| 401 | 用 refreshToken **单飞**刷新（并发只发一次），成功重放原请求；失败清理登录态 |
| 提示 | 默认弹出 `message`；可用 `showErrorMessage: false` 关闭 |
| 重放保护 | 请求标记 `_retried`，避免刷新死循环 |

### 前端权限

- 页面级：路由 `meta.permissions` 与后端权限码一一对应，`MenuProcessor` 过滤
- 按钮级：`v-auth` 指令读取 `/auth/me/profile` 的 `permissions`
- 后端 403 是最终边界，前端仅做体验

## 三、页面裁剪原则

**没有后端接口支撑的页面一律不注册、不保留**。当前保留：

| 页面 | 接口 |
|---|---|
| 登录 | `/auth/login`、`/auth/refresh`、`/auth/logout` |
| 系统概览 | `/health`、`/health/ready`、`/auth/me/profile` |
| 成员管理 | `/system/users`（CRUD / 角色 / 启停 / 重置密码） |
| 角色管理 | `/system/roles`（CRUD / 授权） |
| 菜单权限 | `/system/menus`（四类节点 CRUD） |
| 组织架构 | `/system/orgs`（树 CRUD） |
| 异常页 | 403 / 404 / 500（静态兜底，不请求接口） |

删除：文章、示例、模板、组件演示、结果页、安全设置、内嵌 iframe、注册、找回密码、用户中心、
嵌套菜单、分析/电商/控制台三套演示看板，以及未再使用的 `art-form`、`art-search-bar` 演示组件。

## 四、影响与后续

- 后端 Dockerfile 位于 `apps/server`，构建上下文为 `apps/server`
- 根 `docker-compose.yml` 仅承载 PostgreSQL / Redis 基础设施
- 后续可补：契约一致性测试（Zod schema ↔ contracts 类型）、前端 e2e、CI 矩阵