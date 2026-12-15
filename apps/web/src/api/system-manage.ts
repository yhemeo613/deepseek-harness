import request from '@/utils/http'
import type {
  AuditLogEntry,
  AuditLogListQuery,
  CreateOrgPayload,
  CreatePermissionPayload,
  CreateRolePayload,
  CreateSystemUserPayload,
  OrgNode,
  PageResult,
  PermissionNode,
  Role,
  RoleDetail,
  RoleListQuery,
  SystemUser,
  SystemUserListQuery,
  UpdateOrgPayload,
  UpdatePermissionPayload,
  UpdateRolePayload,
  UpdateSystemUserPayload
} from '@/types/api/contract'

/* ---------------- 组织 ---------------- */

export function fetchGetOrgTree() {
  return request.get<OrgNode[]>({ url: '/system/orgs/tree' })
}

export function fetchCreateOrg(params: CreateOrgPayload) {
  return request.post<OrgNode>({ url: '/system/orgs', params })
}

export function fetchUpdateOrg(id: string, params: UpdateOrgPayload) {
  return request.patch<OrgNode>({ url: `/system/orgs/${id}`, params })
}

export function fetchDeleteOrg(id: string) {
  return request.del<{ id: string }>({ url: `/system/orgs/${id}` })
}

/* ---------------- 角色 ---------------- */

export function fetchGetRoleList(params: RoleListQuery) {
  return request.get<PageResult<Role>>({ url: '/system/roles', params })
}

export function fetchGetRoleDetail(id: string) {
  return request.get<RoleDetail>({ url: `/system/roles/${id}` })
}

export function fetchCreateRole(params: CreateRolePayload) {
  return request.post<Role>({ url: '/system/roles', params })
}

export function fetchUpdateRole(id: string, params: UpdateRolePayload) {
  return request.patch<Role>({ url: `/system/roles/${id}`, params })
}

export function fetchDeleteRole(id: string) {
  return request.del<{ id: string }>({ url: `/system/roles/${id}` })
}

export function fetchAssignRolePermissions(id: string, permissionIds: string[]) {
  return request.put<{ roleId: string; permissionIds: string[] }>({
    url: `/system/roles/${id}/permissions`,
    params: { permissionIds }
  })
}

export function fetchAssignRoleUsers(id: string, userIds: string[]) {
  return request.put<{ roleId: string; userIds: string[] }>({
    url: `/system/roles/${id}/users`,
    params: { userIds }
  })
}

/* ---------------- 菜单/权限 ---------------- */

export function fetchGetPermissionTree() {
  return request.get<PermissionNode[]>({ url: '/system/menus/tree' })
}

export function fetchCreatePermission(params: CreatePermissionPayload) {
  return request.post<PermissionNode>({ url: '/system/menus', params })
}

export function fetchUpdatePermission(id: string, params: UpdatePermissionPayload) {
  return request.patch<PermissionNode>({ url: `/system/menus/${id}`, params })
}

export function fetchDeletePermission(id: string) {
  return request.del<{ id: string }>({ url: `/system/menus/${id}` })
}

/* ---------------- 成员 ---------------- */

export function fetchGetUserList(params: SystemUserListQuery) {
  return request.get<PageResult<SystemUser>>({ url: '/system/users', params })
}

export function fetchCreateUser(params: CreateSystemUserPayload) {
  return request.post<SystemUser>({ url: '/system/users', params })
}

export function fetchUpdateUser(id: string, params: UpdateSystemUserPayload) {
  return request.patch<SystemUser>({ url: `/system/users/${id}`, params })
}

export function fetchDeleteUser(id: string) {
  return request.del<{ id: string }>({ url: `/system/users/${id}` })
}

export function fetchAssignUserRoles(id: string, roleIds: string[]) {
  return request.put<{ userId: string; roleIds: string[] }>({
    url: `/system/users/${id}/roles`,
    params: { roleIds }
  })
}

export function fetchUpdateUserStatus(id: string, isActive: boolean) {
  return request.patch<{ id: string; isActive: boolean }>({
    url: `/system/users/${id}/status`,
    params: { isActive }
  })
}

export function fetchResetUserPassword(id: string, newPassword: string) {
  return request.post<{ id: string; reset: boolean }>({
    url: `/system/users/${id}/reset-password`,
    params: { newPassword }
  })
}

/* ---------------- 审计日志 ---------------- */

export function fetchGetLogList(params: AuditLogListQuery) {
  return request.get<PageResult<AuditLogEntry>>({ url: '/system/logs', params })
}

export function fetchGetLogDetail(id: string) {
  return request.get<AuditLogEntry>({ url: `/system/logs/${id}` })
}