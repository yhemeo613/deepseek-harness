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