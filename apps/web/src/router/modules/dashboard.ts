import { AppRouteRecord } from '@/types/router'

/**
 * 概览页：仅消费 /health 与 /auth/me/profile，无需额外业务接口
 */
export const dashboardRoutes: AppRouteRecord = {
  path: '/dashboard',
  name: 'Dashboard',
  component: '/index/index',
  meta: {
    title: '概览',
    icon: 'ri:pie-chart-line',
    roles: ['R_SUPER', 'R_ADMIN', 'R_USER']
  },
  children: [
    {
      path: 'index',
      name: 'Console',
      component: '/dashboard/index',
      meta: {
        title: '系统概览',
        icon: 'ri:home-smile-2-line',
        keepAlive: false,
        fixedTab: true
      }
    }
  ]
}