<!-- 空间变更流：谁/何时/哪个文档/什么动作；支持按人、动作、时间筛选 -->
<template>
  <div class="p-4">
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <ElButton link @click="router.push(`/docs/spaces/${spaceId}`)">
        <ElIcon class="mr-1"><ArrowLeft /></ElIcon>
        返回空间
      </ElButton>
      <div>
        <h2 class="text-lg font-semibold">变更流</h2>
        <div class="text-xs text-gray-400">{{ space?.name || spaceId }}</div>
      </div>
    </div>

    <ElCard shadow="never">
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <ElSelect v-model="query.action" placeholder="全部动作" clearable class="!w-36">
            <ElOption
              v-for="(label, action) in DOC_ACTIVITY_ACTION_LABELS"
              :key="action"
              :label="label"
              :value="action"
            />
          </ElSelect>
          <ElSelect
            v-model="query.actorId"
            placeholder="全部成员"
            clearable
            filterable
            class="!w-44"
          >
            <ElOption
              v-for="actor in actorOptions"
              :key="actor.id"
              :label="actor.name"
              :value="actor.id"
            />
          </ElSelect>
          <ElDatePicker
            v-model="dateRange"
            type="daterange"
            unlink-panels
            range-separator="至"
            start-placeholder="开始日期"
            end-placeholder="结束日期"
            class="!w-64"
          />
          <ElButton type="primary" @click="search">查询</ElButton>
          <ElButton @click="resetQuery">重置</ElButton>
          <ElButton class="ml-auto" :loading="loading" @click="loadActivities">刷新</ElButton>
        </div>
      </template>

      <ElResult
        v-if="forbidden"
        status="403"
        title="无权查看变更流"
        sub-title="请联系管理员开通 docs:activity:read"
      >
        <template #extra>
          <ElButton type="primary" @click="loadActivities">重试</ElButton>
        </template>
      </ElResult>

      <div v-else v-loading="loading" class="min-h-[320px]">
        <ElEmpty v-if="!loading && !items.length" description="暂无变更记录" />

        <ElTimeline v-else class="pt-2">
          <ElTimelineItem
            v-for="item in items"
            :key="item.id"
            :timestamp="formatDateTime(item.createdAt)"
            placement="top"
          >
            <div class="rounded-md border border-gray-100 p-3">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-sm font-medium">{{ item.actorName || '系统' }}</span>
                <ElTag size="small" :type="DOC_ACTIVITY_ACTION_TYPES[item.action]">
                  {{ DOC_ACTIVITY_ACTION_LABELS[item.action] || item.action }}
                </ElTag>
                <span class="text-sm text-gray-600">{{ actionVerb(item.action) }}</span>
                <ElButton
                  v-if="item.documentId && item.action !== 'DELETE' && item.action !== 'PURGE'"
                  link
                  type="primary"
                  class="!p-0"
                  @click="openDocument(item)"
                >
                  《{{ item.document?.name || item.summary || '文档' }}》
                </ElButton>
                <span v-else class="text-sm text-gray-600">
                  《{{ item.document?.name || item.summary || '文档' }}》
                </span>
                <ElTag v-if="item.action === 'DELETE'" size="small" type="danger" effect="plain">
                  已进回收站
                </ElTag>
                <ElTag v-if="item.action === 'PURGE'" size="small" type="info" effect="plain">
                  已彻底删除
                </ElTag>
                <span class="ml-auto text-xs text-gray-400">
                  {{ formatDateTime(item.createdAt) }}
                </span>
              </div>

              <div v-if="item.summary" class="mt-1 text-sm text-gray-500">{{ item.summary }}</div>

              <div class="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-400">
                <span v-if="activityPath(item)" class="truncate" :title="activityPath(item)">
                  {{ item.action === 'DELETE' ? '原目录：' : '路径：' }}{{ activityPath(item) }}
                </span>
                <ElTag
                  v-if="item.action === 'DELETE' && item.detail"
                  size="small"
                  type="info"
                  effect="plain"
                >
                  回收站剩余 {{ deleteRemainingDays(item.detail) }} 天
                </ElTag>
              </div>
            </div>
          </ElTimelineItem>
        </ElTimeline>

        <div v-if="total > 0" class="mt-3 flex justify-end">
          <ElPagination
            v-model:current-page="query.page"
            v-model:page-size="query.size"
            :total="total"
            :page-sizes="[10, 20, 50]"
            layout="total, sizes, prev, pager, next"
            @current-change="loadActivities"
            @size-change="loadActivities"
          />
        </div>
      </div>
    </ElCard>
  </div>
</template>

<script setup lang="ts">
  import { computed, onMounted, reactive, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { ArrowLeft } from '@element-plus/icons-vue'
  import {
    DOC_ACTIVITY_ACTION_LABELS,
    DOC_ACTIVITY_ACTION_TYPES,
    fetchGetDocSpace,
    fetchGetDocSpaceActivities
  } from '@/api/docs'
  import { activityPath, formatDateTime, trashRemainingDays } from '../utils'
  import type { DocActivity, DocActivityAction, DocSpace } from '@harness/contracts'
  import { isHttpError } from '@/utils/http/error'

  defineOptions({ name: 'DocsActivity' })

  const route = useRoute()
  const router = useRouter()

  const spaceId = computed(() => String(route.params.id || ''))
  const space = ref<DocSpace | null>(null)
  const items = ref<DocActivity[]>([])
  const total = ref(0)
  const loading = ref(false)
  const forbidden = ref(false)
  const actors = ref(new Map<string, string>())

  const query = reactive<{
    action: DocActivityAction | ''
    actorId: string
    page: number
    size: number
  }>({
    action: '',
    actorId: '',
    page: 1,
    size: 20
  })

  const dateRange = ref<[Date, Date] | null>(null)

  const actorOptions = computed(() =>
    Array.from(actors.value.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  )

  function actionVerb(action: DocActivityAction): string {
    if (action === 'CREATE') return '新建了'
    if (action === 'UPDATE') return '更新了'
    if (action === 'DELETE') return '删除了'
    if (action === 'RESTORE') return '恢复了'
    if (action === 'MOVE') return '移动了'
    if (action === 'RENAME') return '重命名了'
    if (action === 'PURGE') return '彻底删除了'
    return '变更了'
  }

  function deleteRemainingDays(detail: Record<string, unknown> | null): number {
    if (!detail) return 0
    const purgeAt = typeof detail.purgeAt === 'string' ? detail.purgeAt : null
    return trashRemainingDays(purgeAt)
  }

  async function loadSpace(): Promise<void> {
    try {
      space.value = await fetchGetDocSpace(spaceId.value)
    } catch {
      space.value = null
    }
  }

  async function loadActivities(): Promise<void> {
    loading.value = true
    forbidden.value = false
    try {
      const result = await fetchGetDocSpaceActivities(spaceId.value, {
        page: query.page,
        size: query.size,
        action: query.action || undefined,
        actorId: query.actorId || undefined,
        from: dateRange.value?.[0]?.toISOString(),
        to: dateRange.value?.[1]?.toISOString()
      })
      items.value = result.items
      total.value = result.meta.total
      const next = new Map(actors.value)
      for (const item of result.items) {
        if (item.actorId) next.set(item.actorId, item.actorName || item.actorId)
      }
      actors.value = next
    } catch (error) {
      items.value = []
      total.value = 0
      forbidden.value = isHttpError(error) && error.code === 403
    } finally {
      loading.value = false
    }
  }

  function search(): void {
    query.page = 1
    void loadActivities()
  }

  function resetQuery(): void {
    query.action = ''
    query.actorId = ''
    query.page = 1
    dateRange.value = null
    void loadActivities()
  }

  function openDocument(item: DocActivity): void {
    if (!item.documentId) return
    router.push(`/docs/documents/${item.documentId}`)
  }

  watch(spaceId, () => {
    query.page = 1
    void loadSpace()
    void loadActivities()
  })

  onMounted(() => {
    void loadSpace()
    void loadActivities()
  })
</script>
