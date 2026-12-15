/**
 * 前后端共享接口契约（唯一事实源）
 *
 * 后端事实源：apps/server/src/common/interfaces/api-envelope.ts + zod DTO
 * 前端消费：apps/web（通过 @harness/contracts 别名）
 *
 * 任何字段调整先改本文件与后端，再改页面。
 */

/** 统一响应包络 */
export interface ApiResponse<T = unknown> {
  /** 业务码：0 成功；失败时等于 HTTP 状态码 */
  code: number
  message: string
  data: T
  /** 文档平台等模块的业务错误码，如 DOCS_409_VERSION_CONFLICT */
  errorCode?: string | null
  /** 失败明细：校验 issues / 依赖健康状态等 */
  errors: unknown[] | Record<string, unknown> | null
  requestId: string | null
  timestamp: string
}

/** 分页元信息 */
export interface PageMeta {
  page: number
  size: number
  total: number
  totalPages: number
  hasNext: boolean
}

/** 分页结果 */
export interface PageResult<T> {
  items: T[]
  meta: PageMeta
}

/** 分页查询参数 */
export interface PageQuery {
  page?: number
  size?: number
}

/* ---------------- 认证 ---------------- */

export interface LoginPayload {
  /** 用户名或邮箱 */
  identifier: string
  password: string
}

export interface AuthTokens {
  accessToken: string
  refreshToken: string
  tokenType: 'Bearer'
  expiresIn: number
}

export interface PublicUser {
  id: string
  email: string
  name: string | null
  role: 'USER' | 'ADMIN'
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface LoginResult extends AuthTokens {
  user: PublicUser
}

/** /auth/me/profile 响应 */
export interface UserProfileResult {
  user: PublicUser
  roles: string[]
  permissions: string[]
}

/** 菜单节点（/auth/me/menus） */
export interface MenuNode {
  id: string
  parentId: string | null
  type: 'DIRECTORY' | 'MENU' | 'BUTTON' | 'API'
  name: string
  code: string | null
  path: string | null
  component: string | null
  icon: string | null
  sort: number
  children: MenuNode[]
}

/* ---------------- 组织 ---------------- */

export type EntityStatus = 'ENABLED' | 'DISABLED'

export interface OrgNode {
  id: string
  name: string
  code: string
  parentId: string | null
  sort: number
  status: EntityStatus
  children: OrgNode[]
}

export interface CreateOrgPayload {
  name: string
  code: string
  parentId?: string | null
  sort?: number
  status?: EntityStatus
}

export type UpdateOrgPayload = Partial<CreateOrgPayload>

/* ---------------- 角色 ---------------- */

export type DataScope = 'ALL' | 'ORG_AND_CHILDREN' | 'ORG_ONLY' | 'SELF' | 'CUSTOM'

export interface Role {
  id: string
  code: string
  name: string
  dataScope: DataScope
  isBuiltin: boolean
  status: EntityStatus
  remark: string | null
  createdAt: string
  updatedAt: string
  userCount?: number
  permissionCount?: number
}

export interface RoleDetail extends Role {
  permissionIds: string[]
  userCount: number
}

export interface RoleListQuery extends PageQuery {
  q?: string
  status?: EntityStatus
}

export interface CreateRolePayload {
  code: string
  name: string
  dataScope?: DataScope
  status?: EntityStatus
  remark?: string
}

export type UpdateRolePayload = Partial<CreateRolePayload>

/* ---------------- 权限/菜单 ---------------- */

export type PermissionType = 'DIRECTORY' | 'MENU' | 'BUTTON' | 'API'

export interface PermissionNode {
  id: string
  parentId: string | null
  type: PermissionType
  name: string
  code: string | null
  path: string | null
  component: string | null
  icon: string | null
  sort: number
  visible: boolean
  status: EntityStatus
  children: PermissionNode[]
}

export interface CreatePermissionPayload {
  parentId?: string | null
  type: PermissionType
  name: string
  code?: string | null
  path?: string | null
  component?: string | null
  icon?: string | null
  sort?: number
  visible?: boolean
  status?: EntityStatus
}

export type UpdatePermissionPayload = Partial<CreatePermissionPayload>

/* ---------------- 成员 ---------------- */

export interface SystemUserRoleRef {
  id: string
  code: string
  name: string
}

export interface SystemUser {
  id: string
  username: string | null
  email: string
  name: string | null
  role: 'USER' | 'ADMIN'
  isActive: boolean
  isBuiltin: boolean
  createdAt: string
  updatedAt: string
  org: { id: string; name: string } | null
  roles: SystemUserRoleRef[]
}

export interface SystemUserListQuery extends PageQuery {
  q?: string
  orgId?: string
  isActive?: boolean
}

export interface CreateSystemUserPayload {
  username?: string
  email: string
  password: string
  name?: string
  orgId?: string | null
  roleIds?: string[]
}

export interface UpdateSystemUserPayload {
  email?: string
  name?: string | null
  orgId?: string | null
  isActive?: boolean
}

/* ---------------- 审计日志 ---------------- */

export interface AuditLogEntry {
  id: string
  module: string
  action: string
  targetType: string | null
  targetId: string | null
  description: string | null
  requestMethod: string
  requestUrl: string
  requestId: string | null
  actorId: string | null
  actorName: string | null
  ip: string | null
  userAgent: string | null
  body: unknown
  before: unknown
  after: unknown
  success: boolean
  errorMessage: string | null
  durationMs: number
  createdAt: string
}

export interface AuditLogListQuery extends PageQuery {
  module?: string
  action?: string
  actorId?: string
  targetType?: string
  targetId?: string
  success?: boolean
  /** ISO 时间，含边界 */
  from?: string
  to?: string
}

/* ---------------- 文档平台（docs） ---------------- */

/** 空间可见性：INTERNAL 全员可见，PRIVATE 仅成员 */
export type DocSpaceVisibility = 'INTERNAL' | 'PRIVATE'
/** 空间状态：DISABLED 仅只读 */
export type DocSpaceStatus = 'ACTIVE' | 'DISABLED'
export type DocSpaceMemberRole = 'VIEWER' | 'EDITOR' | 'OWNER'
export type DocDocumentStatus = 'ACTIVE' | 'DELETED'
export type DocVersionAction = 'CREATE' | 'UPDATE' | 'RESTORE' | 'UPLOAD'
export type DocActivityAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'RESTORE'
  | 'MOVE'
  | 'RENAME'
  | 'PURGE'

/** 空间（列表/详情附带当前用户角色与计数） */
export interface DocSpace {
  id: string
  name: string
  slug: string
  description: string | null
  visibility: DocSpaceVisibility
  status: DocSpaceStatus
  ownerId: string
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
  /** 当前用户在空间内的角色；非成员为 null */
  memberRole?: DocSpaceMemberRole | null
  memberCount?: number
  documentCount?: number
}

export interface CreateDocSpacePayload {
  name: string
  /** 小写字母/数字开头，仅小写字母、数字与连字符，2-50 位 */
  slug: string
  description?: string | null
  visibility?: DocSpaceVisibility
}

export interface UpdateDocSpacePayload {
  name?: string
  description?: string | null
  visibility?: DocSpaceVisibility
  status?: DocSpaceStatus
}

/** 目录节点（path 为空间内全路径） */
export interface DocFolder {
  id: string
  spaceId: string
  parentId: string | null
  name: string
  path: string
  sort: number
  createdAt: string
  updatedAt: string
}

export interface CreateDocFolderPayload {
  name: string
  parentId?: string | null
  sort?: number
}

export interface UpdateDocFolderPayload {
  name?: string
  parentId?: string | null
}

/** 目录树当前层文档摘要（不含正文） */
export interface DocTreeNodeDocument {
  id: string
  name: string
  ext: string
  currentVersionNo: number
  updatedAt: string
}

/** GET /docs/spaces/:id/tree 响应 */
export interface DocTreeResult {
  spaceId: string
  folderId: string | null
  folders: DocFolder[]
  documents: DocTreeNodeDocument[]
}

export interface DocChangeStat {
  added: number
  removed: number
  modified: number
  unchanged: number
  /** 人类可读摘要，如「新增 2 段 · 修改 1 段」 */
  summary: string
}

export interface DocVersion {
  id: string
  documentId: string
  versionNo: number
  blobSha: string
  size: number
  message: string
  authorId: string | null
  authorName: string
  action: DocVersionAction
  changeStat?: DocChangeStat | null
  createdAt: string
}

export interface DocDocumentSummary {
  id: string
  spaceId: string
  folderId: string | null
  path: string
  name: string
  ext: string
  currentVersionId: string | null
  currentVersionNo: number
  size: number
  ownerId: string
  status: DocDocumentStatus
  createdAt: string
  updatedAt: string
}

/** 文档详情：默认当前版本正文，可指定 versionId 读取历史版本 */
export interface DocDocumentDetail extends DocDocumentSummary {
  version: DocVersion | null
  /** html 文本；非文本格式为 base64 */
  content: string | null
  encoding: 'utf8' | 'base64'
}

export interface DocDocumentListQuery extends PageQuery {
  folderId?: string
  q?: string
}

export interface CreateDocDocumentPayload {
  folderId?: string | null
  name: string
  content: string
  message?: string
}

export interface UpdateDocDocumentPayload {
  name?: string
  folderId?: string | null
}

export interface SaveDocVersionPayload {
  /** 必须等于 currentVersionId，否则 409 DOCS_409_VERSION_CONFLICT */
  baseVersionId: string
  content: string
  message?: string
}

export interface RestoreDocVersionPayload {
  baseVersionId: string
  versionId: string
  message?: string
}

export type DocCompareChangeType = 'added' | 'removed' | 'modified' | 'unchanged'

export interface DocCompareChange {
  type: DocCompareChangeType
  /** 块类型：paragraph/heading/table/list…（后端可能扩展） */
  blockType: string
  /** 新文本或公共文本 */
  text: string
  oldText?: string
  newText?: string
  /** 标题级别（heading 时有值） */
  level?: number
  /** xlsx 命中的 sheet 名 */
  sheet?: string
  /** xlsx 行号（1-based） */
  row?: number
  /** pptx 页码（1-based） */
  slide?: number
}

export interface DocCompareSummary {
  added: number
  removed: number
  modified: number
  unchanged: number
}

/** 对比接口回显的版本引用（部分实现直接返回版本 ID 字符串） */
export interface DocCompareVersionRef {
  id: string
  versionNo?: number
  authorName?: string
  createdAt?: string
}

/** GET /docs/documents/:id/compare 响应 */
export interface DocCompareResult {
  from: string | DocCompareVersionRef
  to: string | DocCompareVersionRef
  summary: DocCompareSummary
  changes: DocCompareChange[]
  cached: boolean
  degraded: boolean
}

/** 变更流条目（document 由后端 include 提供） */
export interface DocActivityDocumentRef {
  id: string
  name: string
  path: string
  ext: string
  deletedAt?: string | null
}

export interface DocActivity {
  id: string
  spaceId: string
  documentId: string | null
  actorId: string | null
  actorName: string | null
  action: DocActivityAction
  summary: string | null
  detail: Record<string, unknown> | null
  createdAt: string
  document?: DocActivityDocumentRef | null
}

export interface DocActivityQuery extends PageQuery {
  actorId?: string
  action?: DocActivityAction
  /** ISO 时间，含边界 */
  from?: string
  to?: string
}

/** 回收站条目（后端 P3-407 契约；字段保持宽松以兼容分页包装） */
export interface DocTrashItem {
  /** 文档 ID */
  id: string
  documentId?: string
  spaceId?: string
  name: string
  ext?: string
  /** 文档全路径（含文件名） */
  path: string
  /** 删除时所在目录全路径（后端若直接返回则优先使用） */
  folderPath?: string | null
  folderId?: string | null
  size?: number
  currentVersionNo?: number
  deletedAt: string
  deletedBy?: string | null
  deletedByName?: string | null
  purgeAt?: string | null
  /** 剩余天数（后端计算；缺省时前端按 purgeAt 推算） */
  remainingDays?: number
  /** 兼容后端可能的命名 */
  daysLeft?: number
}

/** POST /docs/spaces/:id/assets 响应 */
export interface DocAssetUploadResult {
  sha256: string
  /** 稳定内部 URL，可直接作为 img src */
  url: string
  ext: string
  mimeType: string
  size: number
}

/* ---------------- 全文检索 ---------------- */

export interface DocSearchHit {
  versionId: string
  versionNo: number
  /** 落后当前版本的版本数 */
  behind: number
  isCurrent: boolean
  snippet: string
}

/** GET /docs/search 单条结果（同一文档多版本已合并） */
export interface DocSearchItem {
  documentId: string
  spaceId: string
  name: string
  ext: string
  path: string
  folderPath: string
  currentVersionNo: number
  /** 主命中版本（优先当前版本） */
  hitVersionNo: number
  behind: number
  isCurrent: boolean
  snippet: string
  hits: DocSearchHit[]
}

export interface DocSearchQuery {
  q: string
  spaceId?: string
  ext?: string
  includeHistory?: boolean
  page?: number
  size?: number
}

/* ---------------- 评论 / 订阅 / 通知 ---------------- */

export interface DocCommentAnchor {
  blockIndex: number
  quote?: string
}

export interface DocComment {
  id: string
  documentId: string
  parentId: string | null
  versionNo: number | null
  anchor?: DocCommentAnchor | null
  content: string
  authorId: string
  authorName: string
  resolved: boolean
  createdAt: string
  updatedAt: string
  replies?: DocComment[]
}

export interface CreateDocCommentPayload {
  content: string
  parentId?: string
  versionNo?: number
  anchor?: DocCommentAnchor | null
}

export interface UpdateDocCommentPayload {
  content?: string
  resolved?: boolean
}

export type DocSubscriptionTarget = 'SPACE' | 'DOCUMENT'

export interface DocNotification {
  id: string
  userId: string
  type:
    | 'VERSION_CREATED'
    | 'DOCUMENT_DELETED'
    | 'DOCUMENT_RESTORED'
    | 'COMMENT_CREATED'
    | 'COMMENT_REPLIED'
  title: string
  body: string | null
  documentId: string | null
  spaceId: string | null
  readAt: string | null
  createdAt: string
}

export interface DocNotificationPage extends PageResult<DocNotification> {
  unreadCount: number
}

/* ---------------- 文件上传 / 预览 ---------------- */

export interface DocPreviewSheet {
  name: string
  rows: string[][]
}

export interface DocPreviewSlide {
  index: number
  paragraphs: string[]
}

export interface DocPreviewBlock {
  type: string
  text: string
  level?: number
  sheet?: string
  slide?: number
}

export interface DocPreviewResult {
  ext: string
  kind: 'xlsx' | 'pptx' | 'blocks'
  sheets?: DocPreviewSheet[]
  slides?: DocPreviewSlide[]
  blocks?: DocPreviewBlock[]
  degraded: boolean
}

/* ---------------- 评审 ---------------- */

export type DocReviewStatus = 'SUBMITTED' | 'APPROVED' | 'REJECTED'

export interface DocReview {
  id: string
  documentId: string
  versionId: string
  versionNo: number
  submitterId: string
  submitterName: string
  reviewerId: string | null
  reviewerName: string | null
  status: DocReviewStatus
  comment: string | null
  createdAt: string
  reviewedAt: string | null
}

/* ---------------- 管理端 ---------------- */

export interface DocAdminStats {
  spaces: number
  documents: number
  versions: number
  trashDocuments: number
  assets: number
  blobs: number
  storageBytes: number
}

export interface DocAdminSettings {
  historySearchEnabled: boolean
  imageUploadEnabled: boolean
  maxUploadMb: number
}
