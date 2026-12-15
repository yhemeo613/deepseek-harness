/**
 * 一级菜单可选图标（Iconify Remix Icon）。
 *
 * 约定：只有一级菜单展示图标，子菜单不展示；
 * 新增/编辑弹窗从这里下拉选择，避免手写图标名出错。
 */
export interface MenuIconOption {
  value: string
  label: string
}

export const MENU_ICON_OPTIONS: MenuIconOption[] = [
  { value: 'ri:dashboard-3-line', label: '仪表盘' },
  { value: 'ri:home-smile-2-line', label: '首页' },
  { value: 'ri:pie-chart-line', label: '概览 / 统计' },
  { value: 'ri:bar-chart-line', label: '报表' },
  { value: 'ri:settings-3-line', label: '系统设置' },
  { value: 'ri:user-line', label: '用户' },
  { value: 'ri:team-line', label: '成员 / 团队' },
  { value: 'ri:user-settings-line', label: '角色权限' },
  { value: 'ri:shield-check-line', label: '安全 / 权限' },
  { value: 'ri:lock-2-line', label: '密码 / 锁' },
  { value: 'ri:menu-line', label: '菜单' },
  { value: 'ri:list-check-2', label: '清单' },
  { value: 'ri:file-text-line', label: '文档' },
  { value: 'ri:file-list-3-line', label: '文件列表 / 日志' },
  { value: 'ri:folder-2-line', label: '文件夹' },
  { value: 'ri:folder-open-line', label: '目录' },
  { value: 'ri:archive-line', label: '归档' },
  { value: 'ri:book-open-line', label: '手册 / 知识库' },
  { value: 'ri:database-2-line', label: '数据库' },
  { value: 'ri:server-line', label: '服务 / 运维' },
  { value: 'ri:code-s-slash-line', label: '代码' },
  { value: 'ri:git-branch-line', label: '分支 / 版本' },
  { value: 'ri:git-compare-line', label: '对比' },
  { value: 'ri:task-line', label: '任务' },
  { value: 'ri:calendar-line', label: '日程' },
  { value: 'ri:bug-line', label: '缺陷' },
  { value: 'ri:test-tube-line', label: '测试' },
  { value: 'ri:building-2-line', label: '组织架构' },
  { value: 'ri:briefcase-line', label: '项目' },
  { value: 'ri:megaphone-line', label: '公告' },
  { value: 'ri:mail-line', label: '邮件' },
  { value: 'ri:notification-3-line', label: '通知' },
  { value: 'ri:search-line', label: '搜索' },
  { value: 'ri:link', label: '链接' }
]