# 文档平台（docs）模块说明

> 对应 PRD：[docs/20-文档版本管理系统PRD.md](../20-文档版本管理系统PRD.md)
> 范围：自建存储与版本的内部文档平台，不依赖 Git / SVN。

## 1. 数据模型

| 表 | Prisma 模型 | 说明 |
|---|---|---|
| `doc_space` | `DocSpace` | 空间：名称、slug、可见性、状态、负责人 |
| `doc_space_member` | `DocSpaceMember` | 空间成员：VIEWER / EDITOR / OWNER |
| `doc_folder` | `DocFolder` | 目录树：空间内全路径 `path`，支持空目录 |
| `doc_document` | `DocDocument` | 文档：当前版本、路径、大小、回收站状态 |
| `doc_blob` | `DocBlob` | 内容寻址：sha256 主键，`refCount` 记录引用 |
| `doc_version` | `DocVersion` | 版本：`versionNo`、blob、作者、动作、变更统计 |
| `doc_activity` | `DocActivity` | 变更流水：CREATE/UPDATE/DELETE/RESTORE/MOVE/RENAME/PURGE |
| `doc_asset` | `DocAsset` | 富文本图片归属：`(spaceId, sha256)` 唯一 |
| `doc_artifact` | `DocArtifact` | 解析产物缓存：TEXT / AST / THUMBNAIL |

`doc_comment` / `doc_subscription` 属 M2（P3-413），本阶段不建表。

## 2. 核心决策

### 2.1 版本只增不减

- 每次保存/上传：`versionNo = currentVersionNo + 1`，写在事务内。
- 恢复历史版本 = 用旧 blob 生成**新版本**（action=`RESTORE`），不删除任何历史。
- 并发保存用 `baseVersionId` 乐观锁：与 `currentVersionId` 不一致返回 `409 DOCS_409_VERSION_CONFLICT`。
- `DocVersion` 唯一键 `(documentId, versionNo)`；`DocDocument.currentVersionId` 唯一，保证一个版本只当前一次。

### 2.2 活跃路径唯一用部分索引

Prisma 不支持声明部分唯一索引，迁移中手工添加：

```sql
CREATE UNIQUE INDEX "doc_document_spaceId_path_active_key"
  ON "doc_document"("spaceId", "path") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX "doc_folder_spaceId_path_active_key"
  ON "doc_folder"("spaceId", "path") WHERE "deletedAt" IS NULL;
```

不能把 `deletedAt` 放进普通唯一键：PostgreSQL 中 NULL 互不相等，起不到约束作用。
软删除后同路径可重新创建。

### 2.3 软删除与清空回收站

- `DocSpace` / `DocFolder` / `DocDocument` 启用软删除：读操作自动过滤 `deletedAt`，物理 `delete` 被 `withSoftDelete` 拦截。
- 回收站清空（P3-408）走专用 purge 流程，用 `$queryRaw` 绕过扩展，并写 `PURGE` 审计。
- 文档删除时写 `deletedAt/deletedBy`，同时 `purgeAt = deletedAt + 30 天` 供自动清理任务扫描。
- 目录删除仅允许空目录；文档的 `folderId` 为 `Restrict`，避免目录误删带走文档。

### 2.4 内容寻址

- 文档正文与图片都按 `sha256` 存 `DocBlob` / `doc_asset`，相同内容只存一份。
- `DocVersion.blobSha` 引用 blob；`DocBlob.refCount` 用于延迟清理。
- 图片不写预签名 URL，正文中保存稳定内部地址 `/api/v1/docs/spaces/:spaceId/assets/:sha256`。

### 2.5 审计字段

- 空间/目录/文档/成员绑定注入 `createdBy`（`withSoftDelete` 扩展），与 RBAC 模型一致。
- 业务写操作仍由全局 `AuditInterceptor` 落 `log_oper`；版本/活动表本身提供业务时间线。

## 3. 迁移说明

- 迁移目录：`prisma/migrations/20261215160000_docs_platform_model/`。
- 因历史迁移 `20261215090000_doc_source_only` 被回滚修改过，`prisma migrate dev` 会要求 reset；本仓库统一用 `prisma migrate deploy` 应用新迁移，禁止 reset 开发库。
- 部分唯一索引不在 Prisma schema 中声明，后续用 `migrate deploy` 而非 `migrate dev` 生成迁移，避免被 diff 删除。

## 4. 存储实现（P3-402）

- 抽象：`apps/server/src/docs/storage/blob-store.ts` 定义注入令牌 `BLOB_STORE` 与 `put/get/exists/delete` 四个方法；正文与解析产物共用。
- 布局与 PRD 8.3 对齐：`blobs/<sha256 前 2 位>/<sha256>`，按内容寻址；相同内容只存一份。
- 驱动由 `DOCS_STORAGE_DRIVER` 选择（`local` | `s3`，默认 `local`），`StorageModule` 用 `useFactory` 装配并导出 `BLOB_STORE`：
  - `LocalBlobStore`：根目录 `DOCS_DATA_DIR`（默认 `./data/docs`）；先写同目录临时文件再 `rename`，原子落盘且失败不留半截文件；重复 put 幂等。
  - `S3BlobStore`：基于 `@aws-sdk/client-s3`，支持 MinIO 及 OSS/COS 兼容模式；`S3_FORCE_PATH_STYLE=true` 适配 MinIO；桶私有，不生成预签名 URL，读取统一经业务层鉴权。
- sha256 严格校验为 64 位小写十六进制：非法输入抛 `BadRequestException`；读取缺失抛 `NotFoundException`；delete 不存在视为成功。
- `driver=s3` 时若缺 `S3_ENDPOINT/S3_BUCKET/S3_ACCESS_KEY/S3_SECRET_KEY`，StorageModule 工厂启动即抛错，错误信息只列变量名、不回显密钥。
- 单测：`apps/server/src/docs/storage/local-blob-store.spec.ts` 用 `os.tmpdir()` 隔离，覆盖 put/get、去重幂等、exists、delete、非法 sha；`s3-blob-store.spec.ts` 仅测 key 生成，不做真实连接。运行：`cd apps/server && NODE_OPTIONS=--experimental-vm-modules pnpm exec jest src/docs/storage`。

## 5. 空间与目录 API（P3-403）

代码：`apps/server/src/docs/spaces/`（控制器/服务）与 `apps/server/src/docs/dto/spaces.dto.ts`（Zod DTO）。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/docs/spaces` | 当前用户可见空间：INTERNAL 全部 + PRIVATE 仅成员，排除软删除；返回成员角色、成员数、文档数 |
| POST | `/api/v1/docs/spaces` | 手动创建空间；创建者自动写入 `DocSpaceMember(role=OWNER)`（同一事务） |
| GET | `/api/v1/docs/spaces/:id` | 空间详情（可见性校验），返回成员数与活跃文档数 |
| PATCH | `/api/v1/docs/spaces/:id` | 仅 OWNER 或 `User.role=ADMIN`；可改 name/description/visibility/status，slug 不可改 |
| DELETE | `/api/v1/docs/spaces/:id` | 仅 OWNER/ADMIN，软删除（deletedAt/deletedBy） |
| GET | `/api/v1/docs/spaces/:id/folders?parentId=` | 当前层目录（懒加载），按 sort、name 排序 |
| POST | `/api/v1/docs/spaces/:id/folders` | 新建空目录；path = 父 path + `/` + name，根目录 path = name |
| GET | `/api/v1/docs/spaces/:id/tree?folderId=` | 当前层 folders + documents 摘要（id/name/ext/currentVersionNo/updatedAt，不含正文） |
| PATCH | `/api/v1/docs/folders/:id` | 重命名/移动；重算自身、全部后代目录及其下文档 path，逐文档写 MOVE/RENAME 活动 |
| DELETE | `/api/v1/docs/folders/:id` | 仅空目录（无子目录、无活跃文档），软删除 |

约束与错误码：

- 错误统一用 Nest `ConflictException` / `NotFoundException` / `ForbiddenException`，异常 body 至少含 `{ code, message }`。
- `DOCS_404_SPACE_NOT_FOUND`、`DOCS_403_SPACE_ACCESS`、`DOCS_403_SPACE_DISABLED`、`DOCS_409_SLUG_EXISTS`、`DOCS_404_FOLDER_NOT_FOUND`、`DOCS_409_FOLDER_EXISTS`、`DOCS_409_FOLDER_NOT_EMPTY`、`DOCS_409_FOLDER_CYCLE`、`DOCS_409_FOLDER_PARENT_INVALID`。
- 目录移动禁止移到自身或后代（按物化 path 前缀判断）；父目录必须同空间且未删除；同空间活跃 path 冲突返回 409。
- 停用（DISABLED）空间只读：写操作返回 `DOCS_403_SPACE_DISABLED`。
- 权限码已由 P3-409 接入：控制器使用 `@RequirePerms('docs:*')`，服务层继续做空间可见性与成员角色（VIEWER/EDITOR/OWNER）的数据级校验；异常 body 的 `code` 由 `AllExceptionsFilter` 输出为 `errorCode`。
- 单测：`cd apps/server && node --experimental-vm-modules node_modules/jest/bin/jest.js src/docs/spaces`（10 条，mock PrismaService，不依赖真实 DB）。

## 6. 回收站 API（P3-408）

代码：`apps/server/src/docs/trash/`（`trash.controller.ts` / `trash.service.ts` / `dto/trash.dto.ts`）。

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/api/v1/docs/spaces/:spaceId/trash?page=&size=` | `docs:trash:read` | 已软删文档列表：`id/name/ext/path/folderId/deletedAt/deletedBy/deletedByName/purgeAt/remainingDays`，按删除时间倒序 |
| POST | `/api/v1/docs/documents/:id/restore-from-trash` | `docs:trash:restore` | 恢复文档；原目录仍在则回原目录，否则回根目录（`folderId=null`、`path=<name>.<ext>`），返回文档摘要与 `restoredToRoot` |
| DELETE | `/api/v1/docs/documents/:id/purge` | `docs:trash:purge` | 单篇彻底删除；body `{ confirmName }` 必须等于空间名 |
| DELETE | `/api/v1/docs/spaces/:spaceId/trash` | `docs:trash:purge` | 清空空间回收站；body `{ confirmName }` 必须等于空间名；返回 `{ purged }` |
| POST | `/api/v1/docs/admin/purge-expired` | `docs:admin:update` | 到期清理 `purgeAt <= now` 的文档（每篇 actor 固定 `system`），不引入调度依赖 |

实现要点：

- 软删除扩展会给所有读操作附加 `deletedAt IS NULL`，因此回收站列表/单篇查询/物理删除全部使用 `$queryRaw` / `$executeRaw`，且只使用模板插值 `${}` 参数化，不拼接 SQL 字符串。
- `remainingDays = max(0, ceil((purgeAt - now) / 24h))`；`purgeAt` 为空的历史数据按 0 处理。
- 恢复前重新用 raw 查询确认文档确实在回收站（未删除返回 409），并校验空间写权限（ADMIN 或空间 OWNER/EDITOR）；停用空间返回 409 `DOCS_409_SPACE_DISABLED`。回到根目录时若同名活跃文档已存在，由部分唯一索引兜底为 409 `DOCS_409_PATH_EXISTS`。
- 彻底删除事务内先写 `PURGE` 活动（`documentId` 为原文档、`detail` 保留 `path/name/versionNo`），再执行 `DELETE FROM doc_document WHERE id = ... AND "deletedAt" IS NOT NULL`；`doc_activity.documentId` 外键为 `SET NULL`，流水在文档物理删除后仍保留。
- 清空回收站要求空间级 OWNER 或全局管理员，逐条写 `PURGE` 后删除，单事务 30s 超时。
- 所有写接口标注 `@Audit({ module: 'docs:trash', targetType: 'doc_document' })`，服务内通过 `AuditContext.set` 补 `targetId/before/after`。
- 错误码：`DOCS_404_SPACE_NOT_FOUND`、`DOCS_403_SPACE_ACCESS`、`DOCS_409_SPACE_DISABLED`、`DOCS_404_DOCUMENT_NOT_FOUND`、`DOCS_409_NOT_IN_TRASH`、`DOCS_409_CONFIRM_MISMATCH`、`DOCS_409_PATH_EXISTS`；异常 body 为 `{ code, message }`，经 `AllExceptionsFilter` 输出 `errorCode`。
- 单测：`cd apps/server && pnpm test src/docs/trash`（11 条，mock `$queryRaw/$executeRaw/$transaction`，覆盖确认名不匹配、未删除文档 purge、原目录缺失恢复根目录、remainingDays 计算等）。

## 7. 富文本图片资产（P3-419）

代码：`apps/server/src/docs/assets/`（控制器/服务/常量）与 `apps/server/src/docs/storage/`（`BlobStore` 扩展）。

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/api/v1/docs/spaces/:spaceId/assets` | `docs:document:update` | `multipart/form-data`，字段名 `file`；png/jpeg/webp/gif，单图 ≤5MB；返回 `{ sha256, ext, mimeType, size, url }` |
| GET | `/api/v1/docs/spaces/:spaceId/assets/:sha256` | `docs:document:read` | 校验空间读权限后直接返回图片字节流（绕过 ApiEnvelope） |

实现要点：

- 内容寻址：`sha256(content)` 为对象键，本地 `<DOCS_DATA_DIR>/assets/<前2位>/<sha>.<ext>`，S3/MinIO `assets/<前2位>/<sha>.<ext>`；与正文 `blobs/**` 分前缀，避免同哈希覆盖。`BlobStore` 新增 `putAsset/getAsset`（实现为必选，接口上保留可选以兼容只消费正文的旧调用方），本地仍为临时文件 + `rename` 原子写，S3 上传前 `HeadObject` 去重。
- 扩展名由服务端按 MIME 映射（`image/jpeg → jpg`），不采信文件名；`normalizeAssetExt` 统一小写并限制 `png|jpg|jpeg|webp|gif`，sha 复用 `assertValidSha`。
- 上传在 multer 层用 `fileFilter` 提前拒绝非白名单 MIME，`limits.fileSize = 5MB`；超限的 `PayloadTooLargeException` 由 `AssetTooLargeFilter` 补 `DOCS_413_ASSET_TOO_LARGE`。服务层再次校验类型/大小，保证绕过 HTTP 直接调用也安全。
- `doc_asset` 以 `(spaceId, sha256)` 唯一：首次上传写入 `ext/mimeType/size/uploadedBy/refCount=1`，重复上传 `update: {}`，保留首次上传者且不重复占用存储；读取只按 `spaceId + sha256` 查归属，跨空间不能互相读取。
- 空间权限：上传要求 ADMIN / 空间所有者 / EDITOR / OWNER，停用空间 409 `DOCS_409_SPACE_DISABLED`；读取要求 ADMIN / 空间所有者 / INTERNAL 登录用户 / PRIVATE 成员。
- 响应头：`Content-Type`、`Content-Length`、`Cache-Control: private, max-age=31536000, immutable`、`X-Content-Type-Options: nosniff`；URL 不含扩展名、不含预签名参数，可长期写入历史版本正文。
- 审计：上传接口标注 `@Audit({ module: 'docs:asset', action: 'upload', targetType: 'doc_asset' })`，服务内 `AuditContext.set` 补 `targetId` 与 `after` 摘要。
- 错误码：`DOCS_400_ASSET_TYPE`（MIME 不支持）、`DOCS_400_ASSET_MISSING`（缺 file/空内容）、`DOCS_413_ASSET_TOO_LARGE`、`DOCS_404_ASSET_NOT_FOUND`、`DOCS_404_SPACE_NOT_FOUND`、`DOCS_403_SPACE_ACCESS`、`DOCS_409_SPACE_DISABLED`；sha 非法为 400（`assertValidSha`）。

## 8. 版本对比与块级差异（P3-406）

代码：`apps/server/src/docs/diff/`，按 `extractors/`（Block 提取）、`diff.ts`（LCS + 相似度纯函数）、`compare.service.ts`（权限/缓存/编排）拆分；`DiffModule` 由 `DocsModule` 装配，仅新增 `StorageModule` 依赖，未改动 documents/spaces/trash/assets 与 schema。

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/api/v1/docs/documents/:id/compare?from=&to=` | `docs:compare:read` | 块级差异；from/to 缺省为「上一版 → 当前版」 |

- `to` 缺省取 `DocDocument.currentVersionId`；`from` 缺省取 `to.versionNo - 1` 的版本；两个版本必须都属于该文档。
- 校验顺序：文档存在（`DOCS_404_DOCUMENT_NOT_FOUND`）→ 空间读权限（ADMIN / 空间所有者 / INTERNAL 登录用户 / 成员，否则 `DOCS_403_SPACE_ACCESS`）→ 版本存在且归属（`DOCS_404_VERSION_NOT_FOUND`）→ from=to（`DOCS_409_COMPARE_SAME_VERSION`，409）。
- 响应：`{ from:{id,versionNo,authorName,createdAt}, to:{...}, summary:{added,removed,modified,unchanged}, changes:[{type,blockType,text,oldText?,newText?,level?}], cached, degraded }`；`modified` 的 `text` 取新文本。

Block 提取（`extractors/`，`EXTRACTOR_VERSION='blocks-v1'`）：

- HTML：仅提取 h1-h6 / p / li / table，忽略 `style`/`script` 与 class/style 属性；去标签、解码常用实体、压缩空白，空文本丢弃；表格单元格以 ` | `、行以 ` / ` 连接。实现只用 `matchAll`/`replace`，不含正则 `.exec`（避免安全扫描误报）。
- Markdown/txt：按 `#` 1-6 级标题与空行拆块；围栏代码块不误判标题。
- docx：`fflate.unzipSync` 读取 `word/document.xml`，`fast-xml-parser` 以 `preserveOrder` 解析；`w:pStyle`（Heading N / 标题 N）或 `w:outlineLvl` 识别标题，`w:tbl` 单元格以 ` | ` 连接；解析失败返回空块并 `degraded=true`。
- pdf：`unpdf` 的 `getDocumentProxy + extractText`（`mergePages=false`），按页/空行拆段落；无文本层（扫描件、中文缺字体映射）返回空数组并 `degraded=true`，不做 OCR。

对比算法（`diff.ts` 纯函数）：LCS 对齐完全相同的 Block；相邻删除/新增合并为替换区间，同 type 且 token Jaccard ≥ 0.4 配对为 `modified`，其余拆 `added`/`removed`。同类型 1:1 且任一侧 ≤8 字的短文本（如 `V1`→`V2`）直接判 `modified`。中文按单字、拉丁/数字按词切 token；标题层级变化视为 modified。超大文档（`n*m > 3e7`）跳过配对直接全删全增，避免内存放大。

缓存：解析结果写入 `doc_artifact(blobSha, kind='AST', extractorVersion='blocks-v1')`，`meta={blocks,degraded}`；唯一键命中直接复用并返回 `cached=true`（两侧都命中才为 true）。提取规则变更必须升 `EXTRACTOR_VERSION`。

单测：`cd apps/server && pnpm test src/docs/diff`（3 套件 19 条，覆盖 HTML 忽略 style/保留 h2/p/li/table、Markdown 拆块、fflate 现场构造 docx、改一段识别 modified、短文本 V1→V2 识别 modified、新增/删除计数、类型不同不配对、LCS 空/全改边界、Artifact 缓存命中、默认版本与 409/404/403 错误码）。`pnpm build` 通过。

## 9. 文档与版本 API（P3-404）

代码：`apps/server/src/docs/documents/`（控制器/服务/DTO）。全局前缀 `/api/v1`。

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/docs/spaces/:spaceId/documents?folderId=&q=&page=&size=` | `docs:document:read` | `folderId` 缺省表示根目录；返回活跃文档摘要 |
| POST | `/docs/spaces/:spaceId/documents` | `docs:document:create` | 新建原生富文本 `.html`，事务内生成 V1、写 blob 与 CREATE 活动 |
| GET | `/docs/documents/:id?versionId=` | `docs:document:read` | 摘要 + 当前/指定版本 + 正文（html 为 utf8，二进制为 base64） |
| PATCH | `/docs/documents/:id` | `docs:document:update` | 重命名/移动；重算 path 并写 RENAME/MOVE 活动 |
| DELETE | `/docs/documents/:id` | `docs:document:delete` | 软删除进回收站，`purgeAt = now + 30d`，写 DELETE |
| GET | `/docs/documents/:id/versions?page=&size=` | `docs:version:read` | 版本号倒序 |
| POST | `/docs/documents/:id/versions` | `docs:document:update` | 保存即新版本；`baseVersionId` 乐观锁 |
| POST | `/docs/documents/:id/restore` | `docs:version:restore` | 用旧 blob 生成新版本（action=RESTORE），不删历史 |
| GET | `/docs/documents/:id/download?versionId=` | `docs:document:download` | 直发字节流；单独写 `log_oper`（版本/IP/UA） |

版本语义：

- `baseVersionId !== currentVersionId` → 409 `DOCS_409_VERSION_CONFLICT`；相同内容 → 409 `DOCS_409_DUPLICATE_CONTENT`。
- `versionNo = currentVersionNo + 1`，与 blob `refCount`、版本行、文档当前指针、activity 在同一事务内；更新时再用 `updateMany(where: currentVersionId=base)` 做二次乐观锁，计数为 0 回滚并 409。
- `DocDocument.path` 为空间内全路径（`目录/标题.html`），活跃路径由部分唯一索引兜底；P2002 统一转 409 `DOCS_409_PATH_EXISTS`。
- `GET documents` 只按 `folderId`（缺省根目录）过滤，跨目录搜索由 P3-412 的 `/docs/search` 承担。
- 单测：`pnpm test src/docs/documents`（6 条，覆盖 V1 创建、409 冲突、重复内容、版本号 +1 与乐观锁、PRIVATE 非成员 403、30 天清理时间）。

## 10. 变更流 API（P3-407）

代码：`apps/server/src/docs/activity/`。

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/docs/spaces/:spaceId/activities` | `docs:activity:read` | 空间变更流；支持 `actorId/action/from/to/page/size` |
| GET | `/docs/documents/:id/activities` | `docs:activity:read` | 文档时间线；文档已进回收站时先由 activity 反查 spaceId 再鉴权 |

- 动作：CREATE / UPDATE / DELETE / RESTORE / MOVE / RENAME / PURGE；响应含 actor、summary、detail、document（name/path/ext/deletedAt）。
- 删除记录保留原目录与 purgeAt；彻底删除后 `documentId` 置空但 PURGE 流水保留。
- 列表测试通过 HTTP 冒烟验证（CREATE/UPDATE 两条按时间倒序）。

## 11. 权限、成员与审计（P3-409）

- `prisma/seed.ts` 新增文档中心权限树：1 目录 + 1 菜单 + 23 个按钮/API，总计 51 个权限节点；六个岗位按 PRD §2 绑定。
- 岗位矩阵：产品/项目经理可建空间、目录、文档并删除/恢复/清空回收站；项目经理额外空间删除与 `docs:admin:*`；前端/后端/数据库只读；测试可上传报告（新建/编辑文档）。
- 控制器统一 `@RequirePerms('docs:*')`；服务层保留空间可见性/成员角色（VIEWER/EDITOR/OWNER）数据级校验，ADMIN 兜底。
- 成员管理：`GET/POST /docs/spaces/:id/members`、`PATCH/DELETE /docs/spaces/:id/members/:userId`，仅空间 OWNER/ADMIN，至少保留一个 OWNER（409 `DOCS_409_LAST_OWNER`）。
- 审计：写接口 `@Audit` + `AuditContext.set` 补 targetId/before/after；下载在控制器内单独记录 `docs:document/download`，含版本、IP、UA。异常 body 的 `code` 经 `AllExceptionsFilter` 输出为顶层 `errorCode`。
- 单测：`pnpm test src/docs/permissions`（3 条：非 OWNER 403、最后一个 OWNER 409、添加成员）；seed 14 条。

## 12. 前端页面（P3-405 / P3-410）

代码：`apps/web/src/views/docs/`、`apps/web/src/api/docs.ts`、`apps/web/src/router/modules/docs.ts`；共享类型在 `packages/contracts/src/index.ts`（`DocSpace` / `DocFolder` / `DocDocumentDetail` / `DocVersion` / `DocCompareResult` / `DocActivity` / `DocTrashItem` / `DocAssetUploadResult` 等）。

| 页面 | 路由 | 页面权限码 | 说明 |
|---|---|---|---|
| 空间列表 | `/docs/spaces` | `docs:space:read` | 空间卡片（文档数/成员数/角色/可见性）、新建空间弹窗、空态与 403 |
| 空间工作台 | `/docs/spaces/:id` | `docs:document:read` | 左 280px 懒加载目录树（目录+文档混排，空目录保留）、右侧文档列表/详情内嵌、面包屑、新建目录/文档 |
| 文档详情 | `/docs/documents/:id` | `docs:document:read` | 独立页复用详情组件；HTML 用 `sandbox` iframe 预览 |
| 文档编辑 | 页内全屏弹层 | `docs:document:update` | 复用 `ArtWangEditor`；新建调用 `POST /spaces/:id/documents`（V1），编辑调用 `POST /documents/:id/versions`（Vn+1） |
| 版本历史/对比 | 文档详情内 Tab/侧栏 | `docs:version:read` / `docs:compare:read` | 版本号/作者/时间/说明、恢复、下载；左右/统一视图、只看变更、added/removed/modified 颜色与摘要 |
| 变更流 | `/docs/spaces/:id/activity` | `docs:activity:read` | 时间线（谁/何时/文档/动作/摘要），按人、动作、时间筛选；删除记录显示原目录与回收站剩余天数 |
| 回收站 | `/docs/spaces/:id/trash` | `docs:trash:read` | 删除人/时间/原目录/剩余天数、恢复；彻底删除与清空需输入空间名二次确认 |

关键交互：

- 目录树使用 `GET /docs/spaces/:id/tree` 逐层懒加载；文件夹节点始终展示（含空目录），文档节点为叶子；点击文档在右侧直接打开详情，不卸载树，保留展开状态。
- 编辑器保存前校验标题；`409 DOCS_409_VERSION_CONFLICT` 时正文不丢失，弹出冲突面板提供「查看差异（`GET /compare`）/ 加载最新版本 / 用本地内容覆盖保存 / 保留我的修改」；相同内容保存按 `DOCS_409_DUPLICATE_CONTENT` 提示不生成版本。
- 图片按钮通过 `ArtWangEditor` 的 customUpload 走 `POST /docs/spaces/:id/assets`（multipart `file`，≤5MB），插入响应中的稳定内部 `url`。
- 删除文档二次确认后进入回收站；彻底删除/清空必须输入空间名称后才能提交（`confirmName`）。
- 统一错误处理：`apps/web/src/api/docs.ts` 暴露 `getDocsErrorCode` / `isDocVersionConflict` / `isDocDuplicateContent`，优先读取响应包络的 `errorCode`，当前 request 封装未透传时以 HTTP 409 + 后端文案兜底；页面按 403/404/空态/加载态分别渲染。
- 路由注册于 `routeModules`，一级菜单「文档中心」配置图标，子页面不配图标；页面级 `meta.permissions` 由 MenuProcessor 过滤，未授权菜单不显示；工作台/详情/变更流/回收站使用 `isHide` 由空间卡片或顶部入口进入。

验证：`pnpm --filter @harness/web build` 通过（含 `vue-tsc --noEmit`）；`pnpm --filter @harness/web` 无 `lint:check` 脚本，使用 `eslint src/views/docs src/api/docs.ts src/router/modules/docs.ts src/router/modules/index.ts` 检查通过。

未完成/依赖：搜索页已由 P3-412 补齐（`/docs/search`，从空间列表「全文检索」进入）。

## 13. 全文检索（P3-412）

代码：`apps/server/src/docs/search/`（检索服务/控制器/文本工具）、`apps/web/src/views/docs/search/index.vue`。

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/api/v1/docs/search?q=&spaceId=&ext=&includeHistory=&page=&size=` | `docs:search:use` | 标题+正文+历史版本；同文档多版本合并 |
| POST | `/api/v1/docs/admin/reindex` | `docs:admin:update` | 重放索引，可限定 `spaceId`；返回 `{scanned,indexed,skipped}` |

索引模型 `doc_search_index`：

- 按版本一行：`(spaceId, documentId, versionId, versionNo, title, ext, content)`，`versionId` 唯一；
- 文档创建/保存/恢复时在同一事务内写入；重命名同步 `updateMany` 标题；删除文档后查询按 `document.deletedAt IS NULL` 排除，彻底删除由外键级联清理；
- 迁移启用 `pg_trgm`，对 `title/content` 建 GIN 索引，`ILIKE '%关键词%'` 可走索引；
- 历史文档可用 reindex 补齐（本次演示数据 6 个版本一次补齐）。

检索语义：

- 可见性：管理员全部；普通用户 INTERNAL 空间 + 本人 OWNER/成员空间；`space.deletedAt IS NULL`。
- 返回 `items[]`：`documentId/spaceId/name/ext/path/folderPath/currentVersionNo/hitVersionNo/behind/isCurrent/snippet/hits[]`。
- 同一文档多版本命中合并为一条；主命中优先当前版本，否则取最近命中版本；`hits[]` 列出命中版本及各自 `behind`。
- `includeHistory=false` 只保留 `versionNo === currentVersionNo` 的命中；历史词在当前版本不存在时返回 0 条。
- 前端结果标注「命中 V3 · 当前 V5 · 落后 2 版」，命中词高亮（不使用 v-html）；点击历史结果进入文档详情并自动预览该版本，对比 Tab 预置 `V3 → 当前 V5`。

验证：

- 单测：`pnpm test src/docs/search`（2 套件 8 条：HTML 提纯、片段截取、多版本合并、历史落后数、关闭历史、标题回退、可见性过滤）。
- HTTP：`q=验收` 命中当前 V1；`q=V2&includeHistory=true` 命中 V3/当前 V5/落后 2；`includeHistory=false` 为 0；标题 `登录` 合并 5 个版本。
- 浏览器：搜索页展示命中版本与高亮，点击历史结果自动预览 V3 并预置 V3→V5 对比。

## 14. 规则版变更摘要（P3-415）

代码：`apps/server/src/docs/documents/change-summary.ts`。

- 保存版本时，用当前版 blob 与新正文分别提取 Block，`diffBlocks` 后生成 `{added,removed,modified,unchanged,summary}`。
- 摘要规则：同类连续改动按「处」计；`新增 N 段 · 删除 N 张表 · 修改 N 个标题`；全是未变 → `无可见正文变化`；空变更 → `无正文变化`。
- 写入位置：`DocVersion.changeStat`；`DocActivity.detail.changeStat`，活动摘要为 `保存版本 V6：修改 1 段`。
- 创建文档生成 `新建文档，共 N 个内容块`；解析失败不阻断保存，摘要缺省。
- 前端版本历史在版本说明下展示摘要（`DocVersion.changeStat.summary`），变更流直接展示带摘要的活动文案。
- 单测：`pnpm test src/docs/documents`（10 条，其中摘要 4 条 + 保存断言 changeStat.modified=1/summary=修改 1 段）。
- HTTP：V5→V6 保存返回 `changeStat {modified:1, summary:"修改 1 段"}`，活动流同步；浏览器版本侧栏显示「修改 1 段」。


## 15. 评论、订阅与通知（P3-413）

代码：`apps/server/src/docs/collab/`、`apps/web/src/views/docs/components/CommentPanel.vue`、`apps/web/src/views/docs/notifications/index.vue`。

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET/POST | `/docs/documents/:id/comments` | `docs:comment:read/create` | 一级评论 + 回复；评论不进入版本 |
| PATCH/DELETE | `/docs/comments/:id` | `docs:comment:create/delete` | 编辑/标记解决/删除；作者或空间 OWNER/管理员 |
| GET | `/docs/subscriptions/status?targetType=&targetId=` | `docs:subscription:manage` | 查询是否订阅空间/文档 |
| POST/DELETE | `/docs/subscriptions` | `docs:subscription:manage` | 订阅/取消订阅，唯一键幂等 |
| GET | `/docs/notifications?unreadOnly=&page=&size=` | `docs:notification:read` | 仅本人通知 + unreadCount |
| POST | `/docs/notifications/:id/read`、`/read-all` | `docs:notification:read` | 单条/全部标记已读 |

数据与规则：

- `doc_comment`：`documentId + parentId` 一级回复；记录 `versionNo` 与可选 `anchor {blockIndex,quote}`；删除父评论级联回复。
- `doc_subscription`：`(userId,targetType,targetId)` 唯一；SPACE/DOCUMENT 两种目标，订阅前校验空间读权限。
- `doc_notification`：无外键（文档彻底删除后通知仍保留）；类型 VERSION_CREATED/DOCUMENT_DELETED/DOCUMENT_RESTORED/COMMENT_CREATED/COMMENT_REPLIED。
- 版本保存/创建/恢复、文档删除、回收站恢复都会通知订阅者（排除操作者本人）；评论/回复通知文档订阅者 + 被回复作者；通知失败只告警不阻断主流程。
- 权限树新增 5 个节点（总 56），六个岗位均可评论/订阅/查看本人通知。
- 前端：文档详情新增「评论」Tab（发表/回复/解决/删除/订阅开关）；空间列表「通知」入口带未读角标；通知页支持只看未读、全部已读、点击跳转文档。
- 单测：`pnpm test src/docs/collab` 7 条（PRIVATE 403、评论通知、二级回复 400、非作者编辑 403、订阅幂等、通知隔离、他人通知 404）。
- HTTP 闭环：bob 订阅 → admin 保存 V7 → bob 收到「《登录》有新版本 V7」→ bob 评论 → admin 收到 COMMENT_CREATED → admin 回复 → bob 收到 COMMENT_REPLIED → bob 全部已读后未读 0。
- 浏览器：评论 Tab 显示 1 条评论 + 回复，发表后计数变 2；通知页未读角标 1，点击后跳转文档并标记已读。


## 16. 文件上传与 xlsx/pptx 预览对比（P3-414）

上传（multipart，内存缓冲上限 `DOCS_MAX_UPLOAD_MB` 默认 50，最大 200）：

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/docs/spaces/:id/documents/upload` | `docs:document:create` | 首传生成 V1（action=UPLOAD），字段 file/folderId?/name?/message? |
| POST | `/docs/documents/:id/upload` | `docs:document:update` | 上传新版本，字段 file/baseVersionId/message?；扩展名必须与文档一致 |

- 扩展名白名单：docx/pdf/xlsx/pptx/md/txt/html；空文件 400；非法名称 400；路径冲突 409 `DOCS_409_PATH_EXISTS`；`baseVersionId` 过期 409 `DOCS_409_VERSION_CONFLICT`；同内容 409 `DOCS_409_DUPLICATE_CONTENT`；类型不一致 409 `DOCS_409_EXT_MISMATCH`。
- 上传写 blob（内容寻址）、版本、搜索索引（`extractBlocks` 提取文本）、activity 与订阅通知。
- 内存缓冲用于当前规模；生产大文件应改流式落盘/直传对象存储。

xlsx/pptx 解析（`diff/extractors/`）：

- xlsx：fflate 解压 workbook/rels/sharedStrings/worksheets；支持 sharedStrings、inlineStr、数字/文本单元格与数字实体解码；按 `r` 还原列、行号；阈值 50 sheet / 5000 行 / 256 列，超限 `degraded=true`。
- pptx：只解压 `ppt/slides/slideN.xml`，按文件名数字排序，收集 `a:p` 内 `a:t` 段落；上限 200 页。
- Block/Change 增加 `sheet/row/slide`；diff 相等判断纳入 sheet/slide、不纳入 row（插入行不会导致后续全部 modified）；变化项携带定位信息。
- `EXTRACTOR_VERSION` 升至 `blocks-v2`，旧缓存自动失效。

预览接口：

`GET /docs/documents/:id/preview?versionId=`（`docs:document:read`，校验空间读权限）：
- xlsx → `{ext,kind:'xlsx',sheets:[{name,rows:string[][]}],degraded}`
- pptx → `{ext,kind:'pptx',slides:[{index,paragraphs:string[]}],degraded}`
- 其他 → `{ext,kind:'blocks',blocks,degraded}`（docx/pdf/md/txt 通用）

前端：

- 空间工作台新增「上传文档」，当前目录作为 folderId；上传成功刷新树/列表并打开文档。
- 非 HTML 文档预览：xlsx 分 sheet 表格（限行/列）、pptx 分页卡片、docx/pdf/md/txt 通用 Block 列表；降级时提示下载。
- 非 HTML 文档头部「上传新版本」，带当前版本 `baseVersionId`，成功后刷新版本。
- 对比页对每个 change 显示 `Sheet · 行 N` / `Slide N` 标签，左右/统一视图均保留。

验证：

- 单测：server 32 套件 / 258 条（新增上传 6 条、xlsx/pptx 解析与 diff、preview）。
- 真实文件 E2E（openpyxl/python-pptx 生成）：
  - v1/v2.xlsx：上传 V1→预览 2 sheet→上传 V2→对比 modified 3（需求行 2/3、排期行 2），带 sheet/row。
  - v1/v2.pptx：上传 V1→预览 2 slides→上传 V2→对比 modified 3，带 slide。
  - 搜索「邮箱」同时命中需求表 V2 与登录方案 V2。
- 浏览器：xlsx 双 sheet 表格、pptx Slide 1/2 卡片、对比 `需求 · 行 2` / `Slide 1` 标签正常；控制台 0 error。


## 17. 评审流（P3-416）

- 表 `doc_review`：documentId/versionId/versionNo、submitter、reviewer、status（SUBMITTED/APPROVED/REJECTED）、comment、reviewedAt；迁移 `20261215200000_doc_review`。
- 权限 3 个（总 59）：`docs:review:read`（全员）、`docs:review:submit`（产品/项目经理）、`docs:review:approve`（项目经理）。
- API：`POST/GET /docs/documents/:id/reviews`、`POST /docs/reviews/:id/approve|reject`；同版本重复提交 409 `DOCS_409_REVIEW_PENDING`，非 SUBMITTED 流转 409 `DOCS_409_REVIEW_STATUS`。
- 提交/通过/驳回写 `DocActivity`（提交评审 Vn / 评审通过 Vn / 评审驳回 Vn：意见），写接口带 @Audit。
- 前端：文档详情「评审」Tab，提交当前版本、时间线、通过/驳回（驳回意见必填）。
- 实测：bob 提交 V7 → 重复 409 → admin 通过；活动流两条记录。review 7 tests、seed 15 tests。

## 18. 对比导出（P3-417）

- `GET /docs/documents/:id/compare/export?from=&to=&format=docx|pdf`，权限 `docs:compare:read`，复用 CompareService。
- docx：`docx` 包生成标题、摘要、逐条 change（新增/删除/修改/未变、sheet/slide/row、旧文新文）。
- pdf：`pdfkit` 生成 A4，按类型着色；字体 `DOCS_PDF_FONT_PATH`，默认 Windows `msyh.ttc` / Linux Noto CJK，缺失 503 `DOCS_503_PDF_FONT`。
- 导出记录 `log_oper`（docs:compare/export，format/from/to/IP/UA，成功失败）。
- 前端 CompareView 增加「导出 Word / 导出 PDF」按钮，下载文件名含版本号。
- 真实 xlsx 对比：docx 含「修改/需求/手机号」；PDF 1 页、pypdf 回读中文正确。export 6 tests。

## 19. 管理端（P3-418）

- `GET /docs/admin/stats`：空间/文档/版本/回收站/asset/blob/存储字节（回收站用参数化 `$queryRaw`）。
- `GET/PATCH /docs/admin/settings`：Redis `docs:settings`，默认 `{historySearchEnabled:true,imageUploadEnabled:true,maxUploadMb:DOCS_MAX_UPLOAD_MB}`；写失败 503，不假保存。
- `POST /docs/admin/cleanup-orphans`：无版本引用且 refCount<=0 的 blob；默认 dry-run，显式 false 才删数据库行（对象文件留给生命周期任务）。
- 复用既有 `POST /docs/admin/purge-expired` 与 `/docs/admin/reindex`。
- 前端 `/docs/admin`：统计卡片、重放索引、清理到期回收站、孤儿 blob dry-run/执行、功能开关保存；空间列表「文档管理」入口。
- 实测：stats 1 空间/8 文档/16 版本；settings PATCH false/80 后读回一致并恢复；cleanup dry-run 0 候选。admin 12 tests。
