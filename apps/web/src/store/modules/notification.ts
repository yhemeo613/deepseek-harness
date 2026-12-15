import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { fetchGetLogList } from '@/api/system-manage'
import type { AuditLogEntry } from '@/types/api/contract'

const LAST_READ_KEY = 'harness-notice-last-read'

/**
 * 通知中心状态
 *
 * 数据源：审计日志（/system/logs，需要 system:log:read）。
 * 未读数 = 上次「全部已读」时间之后新增的记录数，已读时间存 localStorage。
 * 无权限（403）时 items 为空、unreadCount 为 0，面板给出提示。
 */
export const useNotificationStore = defineStore('notificationStore', () => {
  const items = ref<AuditLogEntry[]>([])
  const loading = ref(false)
  const forbidden = ref(false)
  const lastReadAt = ref<string>(localStorage.getItem(LAST_READ_KEY) ?? '')

  const unreadCount = computed(
    () => items.value.filter((item) => !lastReadAt.value || item.createdAt > lastReadAt.value).length
  )

  const failureCount = computed(() => items.value.filter((item) => !item.success).length)

  async function fetchNotifications(): Promise<void> {
    loading.value = true
    forbidden.value = false
    try {
      const result = await fetchGetLogList({ page: 1, size: 10 })
      items.value = result.items
    } catch (error) {
      const code = (error as { code?: number }).code
      forbidden.value = code === 403
      items.value = []
    } finally {
      loading.value = false
    }
  }

  function markAllRead(): void {
    lastReadAt.value = new Date().toISOString()
    localStorage.setItem(LAST_READ_KEY, lastReadAt.value)
  }

  return { items, loading, forbidden, lastReadAt, unreadCount, failureCount, fetchNotifications, markAllRead }
})