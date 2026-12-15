import { AppRouteRecord } from '@/types/router'

/**
 * 个人中心：隐藏路由，仅从右上角用户菜单进入。
 * 数据源：/auth/me/profile（身份+角色+权限）与 PATCH /users/:id（本人改资料）。
 */
export const profileRoutes: AppRouteRecord = {
  path: '/profile',
  name: 'ProfileRoot',
  component: '/index/index',
  meta: {
    title: '个人中心',
    icon: 'ri:user-line',
    isHide: true,
    roles: ['R_SUPER', 'R_ADMIN', 'R_USER']
  },
  children: [
    {
      path: 'index',
      name: 'Profile',
      component: '/profile/index',
      meta: {
        title: '个人中心',
        icon: 'ri:user-line',
        isHide: true,
        isHideTab: true,
        keepAlive: true,
        roles: ['R_SUPER', 'R_ADMIN', 'R_USER']
      }
    }
  ]
}