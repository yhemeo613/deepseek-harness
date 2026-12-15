<!-- 日志审计：/system/logs（分页 + 多条件过滤 + 详情快照） -->
<template>
  <div class="p-4">
    <ElCard shadow="never">
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <ElInput v-model="query.module" placeholder="模块，如 system:user" clearable class="!w-52" />
          <ElInput v-model="query.action" placeholder="动作，如 create" clearable class="!w-44" />
          <ElSelect v-model="query.success" placeholder="结果" clearable class="!w-28">
            <ElOption label="成功" :value="true" />
            <ElOption label="失败" :value="false" />
          </ElSelect>
          <ElDatePicker
            v-model="range"
            type="datetimerange"
            range-separator="至"
            start-placeholder="开始时间"
            end-placeholder="结束时间"
            class="!w-[360px]"
          />
          <ElButton type="primary" @click="reload">查询</ElButton>
          <ElButton @click="resetQuery">重置</ElButton>
        </div>
      </template>

      <ElTable v-loading="loading" :data="items" border stripe>
        <ElTableColumn label="时间" width="180">
          <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
        </ElTableColumn>
        <ElTableColumn prop="module" label="模块" width="150" />
        <ElTableColumn prop="action" label="动作" width="150" />
        <ElTableColumn label="目标" min-width="150">
          <template #default="{ row }">
            <span v-if="row.targetType || row.targetId">
              {{ row.targetType || '-' }} / {{ row.targetId || '-' }}
            </span>
            <span v-else class="text-gray-400">-</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="操作人" min-width="180">
          <template #default="{ row }">
            {{ row.actorName || row.actorId || '匿名' }}
          </template>
        </ElTableColumn>
        <ElTableColumn prop="ip" label="IP" width="130">
          <template #default="{ row }">{{ row.ip || '-' }}</template>
        </ElTableColumn>
        <ElTableColumn label="结果" width="90">
          <template #default="{ row }">
            <ElTag :type="row.success ? 'success' : 'danger'" size="small">
              {{ row.success ? '成功' : '失败' }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="耗时" width="90">
          <template #default="{ row }">{{ row.durationMs }} ms</template>
        </ElTableColumn>
        <ElTableColumn prop="requestUrl" label="请求" min-width="220" show-overflow-tooltip />
        <ElTableColumn label="操作" width="90" fixed="right">
          <template #default="{ row }">
            <ElButton link type="primary" @click="openDetail(row as AuditLogEntry)">详情</ElButton>
          </template>
        </ElTableColumn>
      </ElTable>

      <div class="mt-3 flex justify-end">
        <ElPagination
          v-model:current-page="query.page"
          v-model:page-size="query.size"
          :total="total"
          :page-sizes="[10, 20, 50, 100]"
          layout="total, sizes, prev, pager, next"
          @current-change="reload"
          @size-change="reload"
        />
      </div>
    </ElCard>

    <ElDrawer v-model="detailVisible" title="审计详情" size="600px">
      <template v-if="detail">
        <ElDescriptions :column="1" border size="small">
          <ElDescriptionsItem label="模块 / 动作">
            {{ detail.module }} / {{ detail.action }}
          </ElDescriptionsItem>
          <ElDescriptionsItem label="目标">
            {{ detail.targetType || '-' }} / {{ detail.targetId || '-' }}
          </ElDescriptionsItem>
          <ElDescriptionsItem label="操作人">
            {{ detail.actorName || '-' }}（{{ detail.actorId || '-' }}）
          </ElDescriptionsItem>
          <ElDescriptionsItem label="请求">
            {{ detail.requestMethod }} {{ detail.requestUrl }}
          </ElDescriptionsItem>
          <ElDescriptionsItem label="来源">
            {{ detail.ip || '-' }} · {{ detail.userAgent || '-' }}
          </ElDescriptionsItem>
          <ElDescriptionsItem label="链路 ID">{{ detail.requestId || '-' }}</ElDescriptionsItem>
          <ElDescriptionsItem label="结果">
            <ElTag :type="detail.success ? 'success' : 'danger'" size="small">
              {{ detail.success ? '成功' : '失败' }}
            </ElTag>
            <span v-if="detail.errorMessage" class="ml-2 text-red-500">
              {{ detail.errorMessage }}
            </span>
          </ElDescriptionsItem>
          <ElDescriptionsItem label="耗时">{{ detail.durationMs }} ms</ElDescriptionsItem>
        </ElDescriptions>

        <div v-for="block in snapshotBlocks" :key="block.label" class="mt-4">
          <div class="mb-1 text-sm font-medium text-gray-600">{{ block.label }}</div>
          <pre class="max-h-64 overflow-auto rounded bg-gray-50 p-3 text-xs">{{
            block.value
          }}</pre>
        </div>
      </template>
    </ElDrawer>
  </div>
</template>

<script setup lang="ts">
  import { computed, onMounted, reactive, ref } from 'vue'
  import { fetchGetLogDetail, fetchGetLogList } from '@/api/system-manage'
  import type { AuditLogEntry } from '@/types/api/contract'

  defineOptions({ name: 'Logs' })

  const loading = ref(false)
  const items = ref<AuditLogEntry[]>([])
  const total = ref(0)
  const range = ref<[string, string] | null>(null)

  const query = reactive({
    module: '',
    action: '',
    success: undefined as boolean | undefined,
    page: 1,
    size: 20
  })

  const detailVisible = ref(false)
  const detail = ref<AuditLogEntry | null>(null)

  const snapshotBlocks = computed(() => {
    if (!detail.value) return []
    return [
      { label: '请求体', value: pretty(detail.value.body) },
      { label: '变更前', value: pretty(detail.value.before) },
      { label: '变更后', value: pretty(detail.value.after) }
    ].filter((block) => block.value !== '-')
  })

  const pretty = (value: unknown): string =>
    value === null || value === undefined ? '-' : JSON.stringify(value, null, 2)

  const formatTime = (value: string): string => (value ? new Date(value).toLocaleString() : '-')

  async function reload(): Promise<void> {
    loading.value = true
    try {
      const result = await fetchGetLogList({
        page: query.page,
        size: query.size,
        module: query.module || undefined,
        action: query.action || undefined,
        success: query.success,
        from: range.value?.[0] ? new Date(range.value[0]).toISOString() : undefined,
        to: range.value?.[1] ? new Date(range.value[1]).toISOString() : undefined
      })
      items.value = result.items
      total.value = result.meta.total
    } finally {
      loading.value = false
    }
  }

  function resetQuery(): void {
    query.module = ''
    query.action = ''
    query.success = undefined
    query.page = 1
    range.value = null
    void reload()
  }

  async function openDetail(row: AuditLogEntry): Promise<void> {
    detail.value = await fetchGetLogDetail(row.id)
    detailVisible.value = true
  }

  onMounted(reload)
</script>