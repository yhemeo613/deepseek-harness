import { AppRouteRecord } from '@/types/router'

/**
 * 文档中心路由。
 *
 * 页面与权限码对齐 PRD §3.2 / §11：
 * - 空间列表 docs:space:read
 * - 空间工作台 / 文档详情 docs:document:read
 * - 变更流 docs:activity:read
 * - 回收站 docs:trash:read
 * - 文档管理 docs:admin:read
 *
 * 目录级（/docs）承载菜单图标；子页面不再配置图标。
 * 空间工作台、详情、变更流、回收站依赖 :id 参数，从侧边栏隐藏，
 * 由空间卡片或工作台顶部入口进入。
 */
export const docsRoutes: AppRouteRecord = {
  path: '/docs',
  name: 'Docs',
  component: '/index/index',
  meta: {
    title: '文档中心',
    icon: 'ri:file-text-line'
  },
  children: [
    {
      path: 'spaces',
      name: 'DocsSpaces',
      component: '/docs/spaces/index',
      meta: {
        title: '文档空间',
        keepAlive: true,
        permissions: ['docs:space:read']
      }
    },
    {
      path: 'admin',
      name: 'DocsAdmin',
      component: '/docs/admin/index',
      meta: {
        title: '文档管理',
        isHide: true,
        permissions: ['docs:admin:read']
      }
    },
    {
      path: 'search',
      name: 'DocsSearch',
      component: '/docs/search/index',
      meta: {
        title: '全文检索',
        isHide: true,
        permissions: ['docs:search:use']
      }
    },
    {
      path: 'notifications',
      name: 'DocsNotifications',
      component: '/docs/notifications/index',
      meta: {
        title: '我的通知',
        isHide: true,
        permissions: ['docs:notification:read']
      }
    },
    {
      path: 'spaces/:id',
      name: 'DocsSpaceDetail',
      component: '/docs/spaces/detail',
      meta: {
        title: '空间工作台',
        isHide: true,
        keepAlive: true,
        permissions: ['docs:document:read']
      }
    },
    {
      path: 'documents/:id',
      name: 'DocsDocumentDetail',
      component: '/docs/documents/detail',
      meta: {
        title: '文档详情',
        isHide: true,
        permissions: ['docs:document:read']
      }
    },
    {
      path: 'spaces/:id/activity',
      name: 'DocsActivity',
      component: '/docs/activity/index',
      meta: {
        title: '变更流',
        isHide: true,
        permissions: ['docs:activity:read']
      }
    },
    {
      path: 'spaces/:id/trash',
      name: 'DocsTrash',
      component: '/docs/trash/index',
      meta: {
        title: '回收站',
        isHide: true,
        permissions: ['docs:trash:read']
      }
    }
  ]
}
