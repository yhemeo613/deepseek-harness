import { AppRouteRecord } from '@/types/router'

/**
 * 系统管理路由：四个页面全部对应后端接口
 *
 * | 页面 | 后端接口 | 页面权限码 |
 * |---|---|---|
 * | 成员管理 | /system/users | system:user:read |
 * | 角色管理 | /system/roles | system:role:read |
 * | 菜单权限 | /system/menus | system:menu:read |
 * | 组织架构 | /system/orgs | system:org:read |
 */
export const systemRoutes: AppRouteRecord = {
  path: '/system',
  name: 'System',
  component: '/index/index',
  meta: {
    title: '系统管理',
    icon: 'ri:settings-3-line',
    roles: ['R_SUPER', 'R_ADMIN', 'R_USER']
  },
  children: [
    {
      path: 'user',
      name: 'User',
      component: '/system/user',
      meta: {
        title: '成员管理',
        icon: 'ri:user-line',
        keepAlive: true,
        roles: ['R_SUPER', 'R_ADMIN', 'R_USER'],
        permissions: ['system:user:read']
      }
    },
    {
      path: 'role',
      name: 'Role',
      component: '/system/role',
      meta: {
        title: '角色管理',
        icon: 'ri:user-settings-line',
        keepAlive: true,
        roles: ['R_SUPER', 'R_ADMIN', 'R_USER'],
        permissions: ['system:role:read']
      }
    },
    {
      path: 'menu',
      name: 'Menus',
      component: '/system/menu',
      meta: {
        title: '菜单权限',
        icon: 'ri:menu-line',
        keepAlive: true,
        roles: ['R_SUPER', 'R_ADMIN', 'R_USER'],
        permissions: ['system:menu:read']
      }
    },
    {
      path: 'org',
      name: 'Org',
      component: '/system/org',
      meta: {
        title: '组织架构',
        icon: 'ri:building-2-line',
        keepAlive: true,
        roles: ['R_SUPER', 'R_ADMIN', 'R_USER'],
        permissions: ['system:org:read']
      }
    },
    {
      path: 'log',
      name: 'Logs',
      component: '/system/log',
      meta: {
        title: '日志审计',
        icon: 'ri:file-list-3-line',
        keepAlive: true,
        roles: ['R_SUPER', 'R_ADMIN', 'R_USER'],
        permissions: ['system:log:read']
      }
    }
  ]
}