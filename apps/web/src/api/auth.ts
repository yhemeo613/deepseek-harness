import request from '@/utils/http'
import type {
  AuthTokens,
  LoginPayload,
  LoginResult,
  MenuNode,
  PublicUser,
  UserProfileResult
} from '@/types/api/contract'

/** 登录：identifier 接受用户名或邮箱 */
export function fetchLogin(params: LoginPayload) {
  return request.post<LoginResult>({
    url: '/auth/login',
    params
  })
}

/** 刷新令牌（旧 refresh 一次性作废） */
export function fetchRefresh(refreshToken: string) {
  return request.post<AuthTokens>({
    url: '/auth/refresh',
    params: { refreshToken }
  })
}

/** 登出：拉黑当前 access，吊销 refresh */
export function fetchLogout(refreshToken?: string) {
  return request.post<void>({
    url: '/auth/logout',
    params: refreshToken ? { refreshToken } : undefined
  })
}

/** 当前用户画像：角色码 + 权限码（映射为模板 UserInfo 结构） */
export async function fetchGetUserInfo(): Promise<Api.Auth.UserInfo> {
  const profile = await request.get<UserProfileResult>({
    url: '/auth/me/profile'
  })

  const roleCodes = profile.roles ?? []
  const roles = roleCodes.map((code) => {
    if (code === 'super_admin') return 'R_SUPER'
    if (code === 'default') return 'R_USER'
    return code
  })
  if (roles.length === 0 && profile.user.role === 'ADMIN') roles.push('R_ADMIN')

  return {
    userId: profile.user.id,
    userName: profile.user.name || profile.user.email,
    email: profile.user.email,
    roles,
    permissions: profile.permissions ?? [],
    buttons: profile.permissions ?? []
  }
}

/** 当前用户可见菜单树（目录 + 页面） */
export function fetchGetMenus() {
  return request.get<MenuNode[]>({
    url: '/auth/me/menus'
  })
}

/** 个人中心：原始 profile（含 user.id 与权限码） */
export function fetchGetMyProfile() {
  return request.get<UserProfileResult>({
    url: '/auth/me/profile'
  })
}

/** 个人中心：更新本人资料（后端允许本人改 name/email） */
export function fetchUpdateMyProfile(id: string, payload: { name?: string | null; email?: string }) {
  return request.patch<PublicUser>({
    url: `/users/${id}`,
    params: payload
  })
}