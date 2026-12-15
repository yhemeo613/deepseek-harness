import { AppRouteRecord } from '@/types/router'
import { dashboardRoutes } from './dashboard'
import { systemRoutes } from './system'
import { profileRoutes } from './profile'
import { docsRoutes } from './docs'

/**
 * 动态路由：仅保留有后端接口支撑的页面
 *
 * 契约：
 * - 页面级权限用 meta.permissions（后端权限码），由 MenuProcessor 过滤
 * - 无对应后端接口的页面一律不注册
 */
export const routeModules: AppRouteRecord[] = [
  dashboardRoutes,
  docsRoutes,
  systemRoutes,
  profileRoutes
]
