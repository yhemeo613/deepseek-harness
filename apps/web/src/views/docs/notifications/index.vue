<!-- 我的通知：版本/删除/恢复/评论提醒，支持未读筛选与全部已读 -->
<template>
  <div class="docs-notifications-page">
    <ElCard shadow="never">
      <template #header>
        <div class="flex flex-wrap items-center gap-3">
          <ElButton link type="primary" @click="router.push('/docs/spaces')">← 文档空间</ElButton>
          <ElDivider direction="vertical" />
          <span class="text-base font-medium">我的通知</span>
          <ElBadge v-if="unreadCount" :value="unreadCount" class="ml-1" />
          <div class="ml-auto flex items-center gap-3">
            <label class="flex items-center gap-2 text-sm text-gray-500">
              <ElSwitch v-model="unreadOnly" size="small" @change="reload" />
              只看未读
            </label>
            <ElButton :disabled="!unreadCount" :loading="marking" @click="markAll"
              >全部已读</ElButton
            >
            <ElButton :loading="loading" @click="reload">刷新</ElButton>
          </div>
        </div>
      </template>

      <ElEmpty v-if="!loading && items.length === 0" description="暂无通知" />
      <div v-else v-loading="loading" class="space-y-2">
        <div
          v-for="item in items"
          :key="item.id"
          class="cursor-pointer rounded-lg border p-3 transition hover:border-primary/40 hover:bg-gray-50/60"
          :class="item.readAt ? 'border-gray-100' : 'border-primary/20 bg-primary/5'"
          @click="openNotification(item)"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span v-if="!item.readAt" class="h-2 w-2 rounded-full bg-primary" />
            <span class="text-sm font-medium text-gray-800">{{ item.title }}</span>
            <ElTag size="small" effect="plain" :type="typeTag(item.type)">{{
              typeLabel(item.type)
            }}</ElTag>
            <span class="ml-auto text-xs text-gray-400">{{ formatDateTime(item.createdAt) }}</span>
          </div>
          <p v-if="item.body" class="mt-1 text-sm text-gray-600">{{ item.body }}</p>
        </div>
      </div>

      <div v-if="total > size" class="mt-4 flex justify-end">
        <ElPagination
          v-model:current-page="page"
          :page-size="size"
          :total="total"
          layout="prev, pager, next, total"
          @current-change="load"
        />
      </div>
    </ElCard>
  </div>
</template>

<script setup lang="ts">
  import { onMounted, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { ElMessage } from 'element-plus'
  import {
    fetchGetDocNotifications,
    fetchMarkAllDocNotificationsRead,
    fetchMarkDocNotificationRead
  } from '@/api/docs'
  import type { DocNotification } from '@harness/contracts'
  import { formatDateTime } from '../utils'

  defineOptions({ name: 'DocsNotifications' })

  const router = useRouter()
  const items = ref<DocNotification[]>([])
  const total = ref(0)
  const unreadCount = ref(0)
  const page = ref(1)
  const size = 20
  const loading = ref(false)
  const marking = ref(false)
  const unreadOnly = ref(false)

  function typeLabel(type: DocNotification['type']): string {
    switch (type) {
      case 'VERSION_CREATED':
        return '新版本'
      case 'DOCUMENT_DELETED':
        return '删除'
      case 'DOCUMENT_RESTORED':
        return '恢复'
      case 'COMMENT_CREATED':
        return '评论'
      case 'COMMENT_REPLIED':
        return '回复'
      default:
        return '通知'
    }
  }

  function typeTag(
    type: DocNotification['type']
  ): 'primary' | 'success' | 'warning' | 'danger' | 'info' {
    switch (type) {
      case 'VERSION_CREATED':
        return 'primary'
      case 'DOCUMENT_RESTORED':
        return 'success'
      case 'DOCUMENT_DELETED':
        return 'danger'
      case 'COMMENT_CREATED':
      case 'COMMENT_REPLIED':
        return 'warning'
      default:
        return 'info'
    }
  }

  async function load(): Promise<void> {
    loading.value = true
    try {
      const result = await fetchGetDocNotifications({
        page: page.value,
        size,
        unreadOnly: unreadOnly.value
      })
      items.value = result.items
      total.value = result.meta.total
      unreadCount.value = result.unreadCount
    } catch {
      items.value = []
      total.value = 0
    } finally {
      loading.value = false
    }
  }

  function reload(): void {
    page.value = 1
    void load()
  }

  async function openNotification(item: DocNotification): Promise<void> {
    if (!item.readAt) {
      try {
        await fetchMarkDocNotificationRead(item.id)
        item.readAt = new Date().toISOString()
        unreadCount.value = Math.max(0, unreadCount.value - 1)
      } catch {
        // 不影响跳转
      }
    }
    if (item.documentId) {
      void router.push({
        path: `/docs/documents/${item.documentId}`,
        query: item.spaceId ? { spaceId: item.spaceId } : undefined
      })
    }
  }

  async function markAll(): Promise<void> {
    marking.value = true
    try {
      const result = await fetchMarkAllDocNotificationsRead()
      ElMessage.success(`已标记 ${result.updated} 条为已读`)
      await load()
    } catch {
      // 拦截器已提示
    } finally {
      marking.value = false
    }
  }

  onMounted(load)
</script>
