# 内部文档平台 PRD（v1.0）

> 状态：草案，待评审。
> 本文档是「内部文档平台」全部工单的验收唯一事实源；实现与文档冲突时，先停下来说明，再改文档。
> 关联：[ADR-004 表名模块前缀](adr/ADR-004-表名模块前缀.md) · [ADR-005 软删除与审计](adr/ADR-005-软删除与审计日志.md) · [ADR-006 Monorepo 与契约](adr/ADR-006-前后端Monorepo与契约.md)

---

## 0. 文档信息

| 项 | 内容 |
|---|---|
| 产品名 | 天枢 · 内部文档平台（DocHub） |
| 模块 | `docs`（表名 `doc_*`） |
| 定位 | 公司内部产品文档的**存储 + 版本 + 变更追溯**平台 |
| 不使用 | Git / SVN / GitHub / GitLab / Gitee / 第三方 Office |
| 目标用户 | 产品、项目经理、前端、后端、数据库、测试 |
| 平台 | 桌面浏览器（Chrome / Edge ≥ 110），不做移动端 |
| 修订 | v1.0 / 2026-12-15 / 首版（前端页面 + 后端流程 + 架构/逻辑图） |

### 0.1 一句话

> 产品在平台里写文档、改文档、删文档；研发和测试打开平台就能看到**谁在什么时候改了什么、删了什么、版本之间差在哪**。

---

## 1. 背景与目标

### 1.1 为什么不用 Git / SVN

| 问题 | Git/SVN | 自建平台 |
|---|---|---|
| 存储对象 | 二进制文件，仓库膨胀 | 内容寻址 blob，天然去重 |
| 用户身份 | 需外部账号 + token 绑定 | 直接使用平台账号 |
| 目录 | 无空目录，移动断历史 | 目录表，移动/重命名历史连续 |
| 权限 | 平台 ACL + 系统权限两套 | 一套 RBAC + 空间成员 |
| 变更语义 | commit/branch/rebase | 新增/修改/删除/恢复 + 时间 |
| 运维 | 镜像仓、webhook、限流 | 数据库 + 对象存储 + worker |

**结论**：平台自己就是存储与版本系统，不引入任何外部版本管理工具。

### 1.2 目标（可度量）

| 编号 | 目标 | 度量 |
|---|---|---|
| G1 | 产品能在平台从零写文档 | 新建 → 编辑 → 保存 → V1 成功率 ≥ 99% |
| G2 | 研发/测试能看懂变更 | 变更流点开即见「谁/何时/改了什么」，3 次点击内到达对比 |
| G3 | 删除可追溯、可恢复 | 100% 删除进入回收站；恢复后回到原目录 |
| G4 | 版本对比可读 | 90% 以上改动被正确归入增/删/改 |
| G5 | 存储可控 | 相同内容只存一份；单空间容量可统计 |

### 1.3 非目标

- 多人实时协同编辑（同一文档多光标）
- docx / pdf / xlsx / pptx 在线编辑（只读预览 + 上传新版本）
- 第三方 Office（OnlyOffice / Collabora）
- 文档格式转换全家桶、OCR、电子签章

---

## 2. 用户与角色

### 2.1 六个岗位

| 角色 | 码 | 核心职责 |
|---|---|---|
| 产品经理 | `product_manager` | 建目录、写文档、改文档、删除文档 |
| 项目经理 | `project_manager` | 空间/成员管理、审计、清空回收站 |
| 前端开发 | `frontend_dev` | 读产品文档、版本对比、评论 |
| 后端开发 | `backend_dev` | 同上 |
| 数据库开发 | `db_dev` | 同上 |
| 测试 | `qa_engineer` | 读文档、对比、上传测试报告 |
| 系统管理员 | `super_admin` | 平台运维、全局权限 |

### 2.2 职责矩阵（RACI）

| 流程 | 产品 | 项目经理 | 前端 | 后端 | 数据库 | 测试 | 超管 |
|---|---|---|---|---|---|---|---|
| 创建空间 | 发起 | **执行** | — | — | — | — | 兜底 |
| 新建目录/文档 | **执行** | 执行 | — | — | — | — | — |
| 编辑文档 | **执行** | 执行 | — | — | — | — | — |
| 删除（进回收站） | **执行** | 执行 | — | — | — | — | — |
| 恢复文档 | **执行** | **执行** | — | — | — | — | 兜底 |
| 清空回收站 | **执行** | **执行** | — | — | — | — | **执行** |
| 浏览/对比/下载 | 参与 | 参与 | 参与 | 参与 | 参与 | 参与 | 参与 |
| 评论 | **执行** | **执行** | **执行** | **执行** | **执行** | **执行** | — |
| 空间成员与权限 | — | **执行** | — | — | — | — | 审批 |
| 查看审计 | 发起 | **执行** | — | — | — | — | **执行** |

---

## 3. 信息架构

### 3.1 站点地图

```mermaid
flowchart TD
  Login[登录] --> Home[文档首页 /docs]
  Home --> Spaces[空间列表]
  Home --> Search[全文检索]
  Spaces --> Space[空间工作台 /docs/spaces/:id]
  Space --> Tree[目录树]
  Space --> Doc[文档详情 /docs/documents/:id]
  Space --> Activity[变更流 /docs/spaces/:id/activity]
  Space --> Trash[回收站 /docs/spaces/:id/trash]
  Space --> Settings[空间设置 /docs/spaces/:id/settings]
  Doc --> Editor[编辑 / 文档页内]
  Doc --> History[版本历史]
  Doc --> Compare[版本对比]
```

### 3.2 页面清单

| 页面 | 路由 | 权限 | 说明 |
|---|---|---|---|
| 文档首页 | `/docs` | `docs:space:read` | 我的空间、最近更新、快捷入口 |
| 空间工作台 | `/docs/spaces/:id` | `docs:document:read` | 左目录树 + 右侧内容区 |
| 文档详情 | `/docs/documents/:id` | `docs:document:read` | 预览 + 版本侧栏 + 操作 |
| 文档编辑 | 文档页内弹层/全屏 | `docs:document:update` | 富文本编辑器，保存即版本 |
| 版本历史 | 文档页 Tab | `docs:version:read` | 时间线 + 变更摘要 |
| 版本对比 | 文档页 Tab | `docs:compare:read` | 左右/统一、只看变更 |
| 变更流 | `/docs/spaces/:id/activity` | `docs:activity:read` | 谁改了什么、何时删了什么 |
| 回收站 | `/docs/spaces/:id/trash` | `docs:trash:read` | 恢复 / 彻底删除 |
| 搜索 | `/docs/search` | `docs:search:use` | 标题+正文+历史版本，带版本位置 |
| 空间设置 | `/docs/spaces/:id/settings` | `docs:space:update` | 成员、可见性、危险操作 |

---

## 4. 领域模型与状态

### 4.1 ER 图

```mermaid
erDiagram
  SPACE ||--o{ FOLDER : contains
  SPACE ||--o{ DOCUMENT : contains
  SPACE ||--o{ ACTIVITY : logs
  SPACE ||--o{ SPACE_MEMBER : has
  FOLDER ||--o{ FOLDER : children
  FOLDER ||--o{ DOCUMENT : groups
  DOCUMENT ||--o{ VERSION : has
  DOCUMENT ||--o{ ACTIVITY : logs
  VERSION }o--|| BLOB : references
  BLOB ||--o{ ARTIFACT : derives
```

### 4.2 文档状态机

```mermaid
stateDiagram-v2
  [*] --> ACTIVE: 新建/上传
  ACTIVE --> DELETED: 删除（进回收站）
  DELETED --> ACTIVE: 恢复
  DELETED --> [*]: 清空回收站（物理删除）
```

### 4.3 版本演进

```mermaid
stateDiagram-v2
  [*] --> V1: 新建/首传
  V1 --> V2: 保存（baseVersionId=V1）
  V2 --> V3: 保存
  V3 --> V4: 恢复 V2（生成新版本，不删历史）
  V4 --> V5: 保存
```

> 版本只增不减；「恢复」= 用旧 blob 生成新版本。

---

## 5. 功能需求

### 5.1 空间（手动创建）

- 项目经理/超管创建空间：名称、Slug、描述、可见性。
- 空间成员：`VIEWER` / `EDITOR` / `OWNER`。
- 空间首页：文档数、最近更新、成员、容量。
- 停用空间后只读，不允许新建/编辑。

### 5.2 目录

- 新建目录（支持空目录）、重命名、移动、删除（需为空）。
- 目录树懒加载；面包屑；同层排序。
- 移动目录 = 批量更新其下文档路径，写 `MOVE` 活动。

### 5.3 文档 CRUD

| 操作 | 行为 |
|---|---|
| 新建原生文档 | 目录 + 标题 → 创建 `.html` → 打开编辑器 → 首次保存生成 V1 |
| 编辑 | 富文本编辑器保存即生成新版本 |
| 上传 | docx/pdf/xlsx/pptx/md/txt 作为新版本；首传即 V1 |
| 重命名/移动 | 更新 path，历史连续，写 `MOVE` |
| 删除 | 先进入回收站（软删除），写 `DELETE` |
| 彻底删除 | 清空回收站时物理删除，写 `PURGE` |

**原生富文本能力**：H1–H6、段落、列表、表格、加粗/斜体/下划线、链接、引用、代码块、图片。
**图片**：走 MinIO（S3 兼容）对象存储，内容寻址；单图 ≤ 5MB，支持 png/jpeg/webp/gif。
HTML 中保存**稳定内部地址** `/api/v1/docs/spaces/:spaceId/assets/:sha256`，不保存预签名 URL（会过期，导致历史版本裂图）。

### 5.4 版本

- 每次保存/上传生成 `versionNo + 1`，记录 blob、大小、说明、作者、时间、动作。
- 版本列表：版本号、说明、作者、时间、大小、变更统计。
- 恢复历史版本：以旧 blob 生成新版本，说明默认 `恢复至 Vn`。

### 5.5 版本对比

- 任意两版对比，默认「上一版 → 当前版」。
- 左右分栏 / 统一视图；按标题分组；增/删/改标记；只看变更；上一处/下一处。
- 摘要：`新增 2 段 · 删除 1 表 · 修改 3 处`。
- 对比结果缓存（blobA + blobB + extractorVersion）。

### 5.6 变更感知（核心）

- **文档时间线**：该文档全部版本与操作。
- **空间变更流**：`谁 / 何时 / 哪个文档 / 新增·修改·删除·恢复·移动 / 摘要`。
- **删除追溯**：删除人、删除时间、原目录、回收站剩余天数。
- 支持按人、动作、时间、目录筛选。

### 5.7 搜索（含历史版本）

- 检索标题 + 正文 + **历史版本**。
- 每条结果必须带版本上下文：
  - 命中的版本号（如 V12）
  - 当前版本号（如 V15）
  - 位置关系：「V12 · 当前 V15 · 落后 3 版」或「当前版本」
- 点击结果：历史版本 → 打开「该版本 vs 当前版本」对比；当前版本 → 文档详情。
- 同一文档多版本命中合并为一条，列出命中版本。

### 5.8 回收站（两步删除）

- 删除 → 回收站；列表显示删除人、时间、原目录、剩余天数。
- 恢复 → 回到原目录（或指定目录）。
- **彻底删除 = 清空回收站**：单条/一键清空；输入空间名二次确认；写 `PURGE` 审计。
- 默认保留 30 天，到期自动清理。

### 5.9 评论与订阅（P2）

- 文档级 / 段落级评论，不进入版本。
- 订阅空间/文档：新版本、删除、恢复通知。

### 5.10 权限与审计

- 复用 RBAC：`docs:*` 权限码 + 数据范围 + 空间成员。
- 所有写操作落 `log_oper`，含前后快照；下载单独记录版本/IP/UA。

---

## 6. 前端页面设计

### 6.1 空间工作台（核心页）

```
┌──────────────────────────────────────────────────────────────┐
│ 产品文档库   [搜索]   [+ 新建文档] [+ 新建目录] [变更流] [回收站] │
├──────────────┬───────────────────────────────────────────────┤
│ 目录树 280px │ 面包屑：根目录 / 产品 / 需求                    │
│ ▾ 产品       │ ┌───────────────────────────────────────────┐ │
│   ▸ 需求     │ │ 名称          版本  最后修改   操作        │ │
│   ▸ 设计     │ │ 登录改版 V15  张三  10:32    编辑 对比 删除 │ │
│ ▸ 测试       │ └───────────────────────────────────────────┘ │
│ ▸ 归档       │                                               │
└──────────────┴───────────────────────────────────────────────┘
```

交互：

- 点击目录：右侧加载文档列表；目录节点高亮。
- 点击文档：右侧直接打开文档详情（不跳页），保留树展开状态。
- 新建文档：弹窗填目录 + 标题 → 进入全屏编辑器。
- 空目录：显示「新建文档」引导。

### 6.2 编辑器

```
┌──────────────────────────────────────────────────────────────┐
│ ← 返回   [标题输入]      所属：产品/需求    [保存版本] [关闭]  │
├──────────────────────────────────────────────────────────────┤
│ B I U | H1 H2 | 列表 | 表格 | 链接 | 引用 | 图片              │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  正文编辑区（wangEditor）                                     │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

- 保存需填版本说明（默认「更新文档」）。
- 未保存离开：提示「有未保存修改」。
- 草稿每 30s 写 localStorage，不产生版本。
- 409 冲突：提示「他人已更新」，提供「查看差异 / 覆盖 / 放弃」。
- 图片：工具栏「图片」→ 选文件 → `POST /spaces/:id/assets` → 返回内部 URL → 插入正文；失败提示重试，不影响文字保存。
- 图片不允许外链：粘贴外部图片地址时提示先上传，避免预览/归档时裂图。

### 6.3 版本对比

```
┌──────────────────────────────────────────────────────────────┐
│ 《登录改版》 V14 → V15   新增2 删除1 修改3   [左右|统一] [上一处]│
├───────────────────────────┬──────────────────────────────────┤
│ 旧 V14                    │ 新 V15                           │
│ 第四条 …签字盖章后生效     │ 第四条 …签字盖章或电子签章后生效  │
│ 第六条 …（红删除线）       │ —                                │
│ —                         │ 第八条 …（绿新增）               │
└───────────────────────────┴──────────────────────────────────┘
```

### 6.4 变更流

```
┌──────────────────────────────────────────────────────────────┐
│ 变更流   [全部动作▾] [成员▾] [时间▾]                         │
├──────────────────────────────────────────────────────────────┤
│ 10:32  张三(产品)  修改了《登录改版》 V14→V15   +2段 -1表     │
│ 09:10  李四(测试)  删除了《旧版验收》           回收站 29 天   │
│ 昨天   王五(项目经理) 恢复了《支付流程》         V8           │
└──────────────────────────────────────────────────────────────┘
```

### 6.5 搜索

```
┌──────────────────────────────────────────────────────────────┐
│ [关键词]  空间▾ 格式▾ 只看当前版本 □                          │
├──────────────────────────────────────────────────────────────┤
│ 《登录改版》 产品/需求   命中 V12 · 当前 V15 · 落后 3 版       │
│   …<em>验收标准</em>…                                         │
│ 《支付流程》 产品/支付   命中 当前版本 V8                      │
└──────────────────────────────────────────────────────────────┘
```

### 6.6 回收站

```
┌──────────────────────────────────────────────────────────────┐
│ 回收站  [清空回收站]                                          │
│ 文档        原目录      删除人  删除时间   剩余   操作         │
│ 旧版验收    测试/验收   李四    09:10     29天   恢复 彻底删除 │
└──────────────────────────────────────────────────────────────┘
```

### 6.7 页面状态约定

| 状态 | 处理 |
|---|---|
| 加载 | 骨架屏（树/列表/预览） |
| 空 | 插画 + 主操作按钮 |
| 无权限 | 403 页 + 返回 |
| 保存冲突 | 409 弹窗三选一 |
| 解析失败 | 版本仍在，预览提示可下载 |
| 网络失败 | 保留输入，提供重试 |

---

## 7. 后端业务流程

### 7.1 新建并保存（序列图）

```mermaid
sequenceDiagram
  participant E as 编辑器
  participant A as Docs API
  participant DB as PostgreSQL
  participant O as BlobStore
  E->>A: POST /spaces/:id/documents {folderId, title}
  A->>DB: 校验目录/重名/权限
  A->>O: put(空 HTML) -> sha256
  A->>DB: tx: document + versionNo=1 + activity CREATE
  A-->>E: {documentId, versionId}
  E->>A: PUT /documents/:id/versions {baseVersionId, content}
  A->>DB: currentVersionId == baseVersionId ?
  alt 不一致
    A-->>E: 409 VERSION_CONFLICT
  else 一致
    A->>O: put(content) -> sha256
    A->>DB: tx: versionNo+1 + version + document + activity UPDATE
    A-->>E: {versionNo}
  end
```

### 7.2 删除 / 恢复 / 清空

```mermaid
sequenceDiagram
  participant U as 用户
  participant A as Docs API
  participant DB as PostgreSQL
  U->>A: DELETE /documents/:id
  A->>DB: status=DELETED, deletedAt, activity DELETE
  A-->>U: 200
  U->>A: POST /documents/:id/restore-from-trash
  A->>DB: status=ACTIVE, activity RESTORE
  U->>A: DELETE /spaces/:id/trash (清空)
  A->>DB: 校验二次确认 + activity PURGE
  A->>DB: 物理删除文档/版本（blob 延迟清理）
```

### 7.3 对比

```mermaid
sequenceDiagram
  participant W as Web
  participant A as Docs API
  participant DB as PostgreSQL
  participant C as Diff Cache
  W->>A: GET /documents/:id/compare?from=&to=
  A->>C: 查缓存(shaA,shaB)
  alt 命中
    C-->>A: Change[]
  else 未命中
    A->>DB: 读两个版本的 blob
    A->>A: 提取 Block + 对齐 + 行内 diff
    A->>C: 写缓存
  end
  A-->>W: Change[] + 统计
```

### 7.4 权限校验

```mermaid
flowchart TD
  R[请求] --> L{已登录?}
  L -- 否 --> 401
  L -- 是 --> P{RBAC 权限码?}
  P -- 否 --> 403
  P -- 是 --> S{空间可见/成员?}
  S -- 否 --> 403
  S -- 是 --> W{写操作?}
  W -- 否 --> OK[放行]
  W -- 是 --> M{EDITOR/OWNER?}
  M -- 否 --> 403
  M -- 是 --> OK
```

### 7.5 搜索（含历史版本）

```mermaid
flowchart LR
  Save[保存版本] --> Q[入队索引]
  Q --> X[提取文本]
  X --> I[(检索索引: docId, versionNo, text)]
  S[搜索请求] --> I
  I --> M[按文档聚合命中版本]
  M --> V[补当前 versionNo]
  V --> R[结果: 命中版本 + 当前版本 + 落后 N 版]
```

---

## 8. 系统架构

### 8.1 架构图

```mermaid
flowchart TB
  subgraph Browser
    V[Vue 3 + art-design-pro]
    ED[wangEditor]
    DF[Diff Viewer / pdf.js]
  end

  subgraph API[NestJS API]
    AU[Auth / RBAC]
    D1[Space & Folder]
    D2[Document & Version]
    D3[Compare]
    D4[Activity / Trash]
    D5[Search]
    AS[Audit]
  end

  subgraph Async[BullMQ Worker]
    W1[Parse: docx/pdf/html/md]
    W2[Index]
    W3[Thumbnail]
  end

  subgraph Data
    PG[(PostgreSQL)]
    RD[(Redis)]
    OB[(MinIO / 本地 Blob)]
    MS[(Meilisearch)]
  end

  V -->|/api/v1| AU
  ED --> D2
  DF --> D3
  AU --> D1 & D2 & D3 & D4 & D5
  D2 --> PG
  D2 --> OB
  D2 -->|入队| RD
  W1 --> OB
  W1 --> PG
  W2 --> MS
  D5 --> MS
  D4 --> PG
  AS --> PG
```

### 8.2 模块划分

| 模块 | 职责 |
|---|---|
| `docs/space` | 空间、成员、可见性 |
| `docs/folder` | 目录树、移动/重命名 |
| `docs/document` | 文档 CRUD、版本创建、乐观锁 |
| `docs/version` | 版本列表、恢复 |
| `docs/diff` | Block 提取、对齐、行内 diff、缓存 |
| `docs/activity` | 变更流水、删除追溯 |
| `docs/trash` | 回收站、恢复、清空 |
| `docs/search` | 索引同步、查询、版本上下文 |
| `docs/storage` | BlobStore 抽象（本地/MinIO） |
| `docs/worker` | 解析、索引、缩略图异步任务 |

### 8.3 存储设计（MinIO / S3）

**布局**

```
bucket: docs
  blobs/<sha256[0:2]>/<sha256>          # 文档内容（html/docx/pdf…）
  assets/<sha256[0:2]>/<sha256>.<ext>   # 富文本图片
  artifacts/<sha256[0:2]>/<sha256>.*    # 抽取文本/AST/缩略图
```

**访问策略**

| 对象 | 读 | 写 |
|---|---|---|
| 文档 blob | 后端流式返回（校验空间权限） | 后端 SDK 写入 |
| 富文本图片 | `GET /spaces/:spaceId/assets/:sha256`，校验空间读权限后流式返回 | `POST /spaces/:spaceId/assets` 上传 |
| 预签名 URL | **不写入文档**，仅用于临时导出/下载 | — |

- 桶保持私有；不使用匿名读。
- 图片按内容哈希去重；同一张图在多个文档引用只存一份。
- `doc_asset` 记录 `(spaceId, sha256)` 归属，用于权限校验与引用统计。
- 无引用资产/文档由每日任务延迟清理（7 天宽限）。

**部署**

```yaml
minio:
  image: minio/minio:latest
  command: server /data --console-address ":9001"
  environment:
    MINIO_ROOT_USER: docs
    MINIO_ROOT_PASSWORD: <强口令>
  ports: ['9000:9000', '9001:9001']
  volumes: ['minio_data:/data']
```

后端环境变量：

| 变量 | 说明 |
|---|---|
| `S3_ENDPOINT` | `http://minio:9000` 或 `https://oss-xxx.aliyuncs.com` |
| `S3_REGION` | 默认 `us-east-1`（MinIO 可任意） |
| `S3_BUCKET` | `docs` |
| `S3_ACCESS_KEY / S3_SECRET_KEY` | 访问凭证 |
| `S3_FORCE_PATH_STYLE` | MinIO 为 `true`，云 OSS 视兼容模式 |

> 代码只依赖 S3 API：本地/内网用 MinIO，未来换阿里云 OSS、腾讯云 COS 只改环境变量。

---

## 9. 数据模型

### 9.1 表清单

| 表 | 说明 |
|---|---|
| `doc_space` | 空间 |
| `doc_space_member` | 空间成员 |
| `doc_folder` | 目录树 |
| `doc_document` | 文档（当前版本、路径、状态） |
| `doc_blob` | 内容寻址存储（文档内容 + 图片） |
| `doc_asset` | 富文本图片归属：spaceId + sha256，用于权限与引用 |
| `doc_version` | 版本（versionNo、blob、作者、动作） |
| `doc_activity` | 变更流水 |
| `doc_artifact` | 解析产物缓存（文本/AST/缩略图） |
| `doc_comment` | 评论（P2） |
| `doc_subscription` | 订阅（P2） |

### 9.2 关键字段

```prisma
model DocDocument {
  id               String   @id @default(cuid())
  spaceId          String
  folderId         String?
  path             String   @db.VarChar(1000)
  name             String   @db.VarChar(255)
  ext              String   @db.VarChar(20)
  currentVersionId String?
  currentVersionNo Int      @default(0)
  size             Int      @default(0)
  ownerId          String   @db.VarChar(64)
  status           DocDocumentStatus @default(ACTIVE)
  deletedAt        DateTime?
  deletedBy        String?  @db.VarChar(64)
  @@unique([spaceId, path]) // 活跃记录用部分唯一索引
}

model DocVersion {
  id          String   @id @default(cuid())
  documentId  String
  versionNo   Int
  blobSha     String   @db.VarChar(64)
  size        Int
  message     String   @db.VarChar(1000)
  authorId    String?  @db.VarChar(64)
  authorName  String   @db.VarChar(100)
  action      DocVersionAction @default(UPDATE)
  changeStat  Json?
  createdAt   DateTime @default(now())
  @@unique([documentId, versionNo])
}
```

> 活跃文档路径唯一性用部分唯一索引 `WHERE deletedAt IS NULL`；不能把 `deletedAt` 放进普通唯一键（PG 中 NULL 互不相等）。

---

## 10. API 设计

前缀 `/api/v1/docs`。

### 10.1 空间与目录

| 方法 | 路径 | 权限 |
|---|---|---|
| GET/POST | `/spaces` | `docs:space:read` / `create` |
| GET/PATCH/DELETE | `/spaces/:id` | read / update / delete |
| GET/POST | `/spaces/:id/folders` | `docs:folder:read` / `create` |
| PATCH/DELETE | `/folders/:id` | `docs:folder:update` / `delete` |

### 10.2 文档与版本

| 方法 | 路径 | 权限 |
|---|---|---|
| GET | `/spaces/:id/tree?folderId=` | `docs:document:read` |
| GET | `/spaces/:id/documents?folderId=&q=` | `docs:document:read` |
| POST | `/spaces/:id/documents` | `docs:document:create` |
| GET | `/documents/:id` | `docs:document:read` |
| PATCH | `/documents/:id` | `docs:document:update` |
| DELETE | `/documents/:id` | `docs:document:delete` |
| POST | `/documents/:id/versions` | `docs:document:update` |
| GET | `/documents/:id/versions` | `docs:version:read` |
| POST | `/documents/:id/restore` | `docs:version:restore` |
| GET | `/documents/:id/compare?from=&to=` | `docs:compare:read` |
| GET | `/documents/:id/download?versionId=` | `docs:document:download` |
| POST | `/spaces/:id/assets` | `docs:document:update` | 上传富文本图片（≤5MB） |
| GET | `/spaces/:id/assets/:sha256` | `docs:document:read` | 读取图片（校验空间权限，流式返回） |

### 10.3 变更 / 回收站 / 搜索

| 方法 | 路径 | 权限 |
|---|---|---|
| GET | `/spaces/:id/activities` | `docs:activity:read` |
| GET | `/documents/:id/activities` | `docs:activity:read` |
| GET | `/spaces/:id/trash` | `docs:trash:read` |
| POST | `/documents/:id/restore-from-trash` | `docs:trash:restore` |
| DELETE | `/documents/:id/purge` | `docs:trash:purge` |
| DELETE | `/spaces/:id/trash` | `docs:trash:purge` |
| GET | `/search?q=&spaceId=&ext=&includeHistory=` | `docs:search:use` |

### 10.4 保存请求

```json
{
  "baseVersionId": "v12",
  "content": "<h1>标题</h1><p>正文</p>",
  "message": "补充验收标准"
}
```

- `baseVersionId` 必须等于 `currentVersionId`，否则 `409 DOCS_409_VERSION_CONFLICT`。
- 相同内容返回 `409 DUPLICATE_CONTENT`。

### 10.5 搜索响应

```json
{
  "items": [
    {
      "documentId": "d1",
      "name": "登录改版",
      "folderPath": "产品/需求",
      "hitVersionNo": 12,
      "currentVersionNo": 15,
      "behind": 3,
      "isCurrent": false,
      "snippet": "…验收标准…"
    }
  ]
}
```

---

## 11. 权限码

| 权限码 | 说明 |
|---|---|
| `docs:space:read/create/update/delete` | 空间 |
| `docs:folder:read/create/update/delete` | 目录 |
| `docs:document:read/create/update/delete/download` | 文档 |
| `docs:version:read/restore` | 版本 |
| `docs:compare:read` | 对比 |
| `docs:activity:read` | 变更流 |
| `docs:trash:read/restore/purge` | 回收站 |
| `docs:search:use` | 搜索 |
| `docs:admin:read/update` | 管理 |

- 产品/项目经理：create/update/delete + purge。
- 研发/测试：read + compare + comment，默认只读。
- 超管：全部。

---

## 12. 非功能需求

| 项 | 指标 |
|---|---|
| 文档树（1 万文档） | P95 ≤ 800ms |
| 文档详情/版本列表 | P95 ≤ 500ms |
| 保存（1MB 富文本） | P95 ≤ 1.5s |
| 对比（缓存命中） | P95 ≤ 300ms |
| 对比（10MB docx） | ≤ 20s |
| 搜索 | P95 ≤ 500ms |
| 单文件 | ≤ 200MB |
| 单空间文档 | ≤ 1 万 |
| 单文档版本 | ≤ 5,000 |

安全：

- HTML 白名单 sanitize；预览 sandbox iframe；CSP。
- 下载/编辑二次鉴权；blob 私有桶。
- 审计只追加；下载记录 IP/UA。

---

## 13. 异常与边界

| 场景 | 行为 |
|---|---|
| 并发保存 | 409 三选一（查看差异/覆盖/放弃） |
| 相同内容保存 | 409 DUPLICATE_CONTENT |
| 目录同层重名 | 409 |
| 删除非空目录 | 409，提示先移动/删除子项 |
| 恢复时原目录已删 | 恢复到根目录并提示 |
| 清空回收站 | 输入空间名二次确认；写 PURGE |
| 文档损坏 | 版本保留；预览提示可下载 |
| 图片 > 5MB | 拒绝并提示压缩 |
| 对象存储不可用 | 图片上传失败并提示；文档正文可保存，不影响版本 |
| 历史版本检索 | 结果标注落后版本数 |

---

## 14. 验收场景

| ID | Given | When | Then |
|---|---|---|---|
| E2E-01 | 新空间 | 新建目录「需求」→ 新建文档 → 编辑 → 保存 | 文档 V1，作者=本人，目录有该文档 |
| E2E-02 | V1 | 再次编辑保存 | V2，对比 V1→V2 显示具体改动 |
| E2E-03 | 两人基于 V2 | 先后保存 | 后者 409，刷新后可重试 |
| E2E-04 | 文档在「需求/登录」 | 移动到「需求/改版」 | 历史连续，变更流记录 MOVE |
| E2E-05 | 删除文档 | 回收站 | 显示删除人/时间/原目录；恢复回原目录 |
| E2E-06 | 研发看空间 | 变更流 | 看到「谁 何时 改/删了什么」，可跳对比 |
| E2E-07 | 搜索历史版本关键词 | 查询 | 显示命中 V12、当前 V15、落后 3 版；点击进对比 |
| E2E-08 | 上传 docx 新版本 | 保存 | Vn+1，对比段落级差异，作者=上传人 |

---

## 15. 里程碑与工时

### M1 · 存储与版本（26 人日）

| 工单 | 内容 | 人日 |
|---|---|---|
| P3-401 | 数据模型：space/folder/document/blob/version/activity | 2 |
| P3-402 | BlobStore：内容寻址、去重、读写 | 2 |
| P3-403 | 空间/目录树 API | 2 |
| P3-404 | 文档 CRUD + 保存即版本 + 409 | 3 |
| P3-405 | 富文本编辑器 + 新建/编辑页 | 3 |
| P3-406 | 预览 + 版本对比（HTML/docx/pdf/md） | 3 |
| P3-407 | 变更流 + 删除追溯 | 2 |
| P3-408 | 回收站 / 恢复 / 清空 | 2 |
| P3-409 | 权限码 + 审计 + 下载审计 | 1 |
| P3-410 | 前端空间/树/详情整合 | 3 |
| P3-411 | 旧代码清理与数据迁移 | 1 |
| P3-419 | MinIO 接入与富文本图片上传（内容寻址 + 权限读取） | 2 |

### M2 · 检索与协作（10 人日）

| 工单 | 内容 | 人日 |
|---|---|---|
| P3-412 | 全文检索（含历史版本 + 版本上下文） | 3 |
| P3-413 | 评论 + 订阅 | 3 |
| P3-414 | xlsx/pptx 预览与对比 | 3 |
| P3-415 | 变更摘要规则版 | 1 |

### M3 · 治理（8 人日）

| 工单 | 内容 | 人日 |
|---|---|---|
| P3-416 | 评审流（提交 → 评审 → 发布） | 4 |
| P3-417 | 对比导出 PDF / 修订版 docx | 2 |
| P3-418 | 管理端任务/容量/开关 | 2 |

合计 **44 人日**（不含 30% 缓冲）。

### 15.1 攻坚内容

| 攻坚项 | 难点 | 方案 | 工时 |
|---|---|---|---|
| 自建版本模型 | versionNo 并发、恢复一致性 | 事务内 `versionNo=current+1` + `baseVersionId` 乐观锁 + activity 同事务 | 2d |
| 内容寻址 | 去重、引用、清理 | sha256 存储；版本引用；无引用延迟清理 | 2d |
| 富文本对比 | HTML 噪声 | 只提取 h1-6/p/li/table 为 Block | 2d |
| 变更感知 | 研发要一眼看懂 | activity + 版本摘要 + 时间线统一文案 | 2d |
| 历史版本检索 | 索引量、版本位置 | 按 versionNo 索引；结果补当前版本与落后数 | 2d |
| 大文件预览 | 200MB docx/pdf | 异步解析；超阈值降级下载 | 2d |
| 旧数据迁移 | 已有文档/版本 | blob 搬入对象存储，重排 versionNo，写 activity | 2d |
| 图片资产权限与回收 | 图片 URL 不带版本权限，易越权/孤儿 | `/spaces/:id/assets/:sha` 二次鉴权；doc_asset 记归属；无引用延迟清理 | 2d |

---

## 16. 风险与决策

| 风险 | 应对 |
|---|---|
| Blob 存储增长 | 去重 + 空间配额 + 无引用清理 |
| 富文本对比噪声 | 只比结构化块，屏蔽 style/class |
| 并发保存覆盖 | `baseVersionId` 乐观锁 + 409 |
| 历史检索成本 | 只索引有意义的版本（合并同文）；可关闭 |
| 迁移丢历史 | dry-run + 对账（版本数/大小/hash） |
| 误删 | 两步删除 + 二次确认 + 审计 |

### 已决策

| 决策 | 结论 |
|---|---|
| 空间创建 | 手动创建，项目经理/超管维护 |
| 删除 | 两步：回收站 → 清空回收站；产品/项目经理/超管可清空 |
| 富文本图片 | **走 MinIO 对象存储**（S3 兼容），内容寻址；文档内保存稳定内部 URL，不用预签名；单图 ≤ 5MB |
| 历史版本检索 | 纳入；结果展示命中版本、当前版本、落后版本数 |