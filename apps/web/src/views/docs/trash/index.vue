<!-- 空间回收站：删除人/时间/原目录/剩余天数；恢复；彻底删除与清空需输入空间名确认 -->
<template>
  <div class="p-4">
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <ElButton link @click="router.push(`/docs/spaces/${spaceId}`)">
        <ElIcon class="mr-1"><ArrowLeft /></ElIcon>
        返回空间
      </ElButton>
      <div>
        <h2 class="text-lg font-semibold">回收站</h2>
        <div class="text-xs text-gray-400">{{ space?.name || spaceId }}</div>
      </div>
      <div class="ml-auto flex items-center gap-2">
        <ElButton :loading="loading" @click="loadTrash">刷新</ElButton>
        <ElButton
          v-auth="'docs:trash:purge'"
          type="danger"
          plain
          :disabled="!items.length"
          @click="openPurgeAll"
        >
          清空回收站
        </ElButton>
      </div>
    </div>

    <ElCard shadow="never">
      <ElAlert
        class="mb-3"
        type="info"
        :closable="false"
        show-icon
        title="删除的文档保留 30 天，恢复后回到原目录；原目录已删除时恢复到根目录。"
      />

      <ElResult
        v-if="forbidden"
        status="403"
        title="无权查看回收站"
        sub-title="请联系管理员开通 docs:trash:read"
      >
        <template #extra>
          <ElButton type="primary" @click="loadTrash">重试</ElButton>
        </template>
      </ElResult>

      <div v-else v-loading="loading" class="min-h-[280px]">
        <ElTable v-if="items.length" :data="items" border stripe>
          <ElTableColumn label="文档" min-width="200">
            <template #default="{ row }">
              <div class="flex items-center gap-2">
                <ElIcon><Document /></ElIcon>
                <span class="truncate">{{ row.name }}{{ row.ext ? `.${row.ext}` : '' }}</span>
              </div>
            </template>
          </ElTableColumn>
          <ElTableColumn label="原目录" min-width="180">
            <template #default="{ row }">
              <span class="text-sm text-gray-600">{{ originalFolder(row as DocTrashItem) }}</span>
            </template>
          </ElTableColumn>
          <ElTableColumn label="删除人" width="140">
            <template #default="{ row }">
              {{ row.deletedByName || row.deletedBy || '-' }}
            </template>
          </ElTableColumn>
          <ElTableColumn label="删除时间" width="180">
            <template #default="{ row }">{{ formatDateTime(row.deletedAt) }}</template>
          </ElTableColumn>
          <ElTableColumn label="剩余" width="100">
            <template #default="{ row }">
              <ElTag :type="remaining(row) <= 3 ? 'danger' : 'warning'" size="small">
                {{ remaining(row) }} 天
              </ElTag>
            </template>
          </ElTableColumn>
          <ElTableColumn label="操作" width="190" fixed="right">
            <template #default="{ row }">
              <ElButton
                v-auth="'docs:trash:restore'"
                link
                type="primary"
                :loading="restoringId === row.documentId || restoringId === row.id"
                @click="restore(row as DocTrashItem)"
              >
                恢复
              </ElButton>
              <ElButton
                v-auth="'docs:trash:purge'"
                link
                type="danger"
                @click="openPurgeOne(row as DocTrashItem)"
              >
                彻底删除
              </ElButton>
            </template>
          </ElTableColumn>
        </ElTable>

        <ElEmpty v-if="!loading && !items.length" description="回收站为空" />
      </div>
    </ElCard>

    <!-- 二次确认：输入空间名 -->
    <ElDialog
      v-model="purgeVisible"
      :title="purgeMode === 'all' ? '清空回收站' : '彻底删除文档'"
      width="480px"
    >
      <ElAlert
        type="error"
        :closable="false"
        show-icon
        :title="
          purgeMode === 'all'
            ? '清空后所有文档与版本将被物理删除，无法恢复。'
            : `「${purgeTarget?.name ?? ''}」将被物理删除，无法恢复。`
        "
      />
      <div class="mt-3 text-sm text-gray-600">
        请输入空间名称
        <strong class="text-red-500">{{ space?.name || '（空间名加载中）' }}</strong>
        以确认：
      </div>
      <ElInput
        v-model="confirmName"
        class="mt-2"
        :placeholder="space?.name || '空间名称'"
        @keyup.enter="submitPurge"
      />
      <template #footer>
        <ElButton @click="purgeVisible = false">取消</ElButton>
        <ElButton
          type="danger"
          :loading="purging"
          :disabled="!canConfirmPurge"
          @click="submitPurge"
        >
          {{ purgeMode === 'all' ? '确认清空' : '确认彻底删除' }}
        </ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<script setup lang="ts">
  import { computed, onMounted, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { ElMessage } from 'element-plus'
  import { ArrowLeft, Document } from '@element-plus/icons-vue'
  import {
    fetchGetDocSpace,
    fetchGetDocTrash,
    fetchPurgeDocDocument,
    fetchPurgeDocSpaceTrash,
    fetchRestoreDocFromTrash
  } from '@/api/docs'
  import { formatDateTime, pathSegments, trashRemainingDays } from '../utils'
  import type { DocSpace, DocTrashItem } from '@harness/contracts'
  import { isHttpError } from '@/utils/http/error'

  defineOptions({ name: 'DocsTrash' })

  const route = useRoute()
  const router = useRouter()

  const spaceId = computed(() => String(route.params.id || ''))
  const space = ref<DocSpace | null>(null)
  const items = ref<DocTrashItem[]>([])
  const loading = ref(false)
  const forbidden = ref(false)
  const restoringId = ref<string | null>(null)

  const purgeVisible = ref(false)
  const purgeMode = ref<'one' | 'all'>('one')
  const purgeTarget = ref<DocTrashItem | null>(null)
  const confirmName = ref('')
  const purging = ref(false)

  const canConfirmPurge = computed(
    () => !!space.value?.name && confirmName.value.trim() === space.value.name
  )

  function remaining(item: DocTrashItem): number {
    return trashRemainingDays(item.purgeAt, item.remainingDays ?? item.daysLeft)
  }

  function originalFolder(item: DocTrashItem): string {
    if (item.folderPath) return item.folderPath
    const segments = pathSegments(item.path)
    segments.pop()
    return segments.length ? segments.join('/') : '根目录'
  }

  function documentIdOf(item: DocTrashItem): string {
    return item.documentId || item.id
  }

  async function loadSpace(): Promise<void> {
    try {
      space.value = await fetchGetDocSpace(spaceId.value)
    } catch {
      space.value = null
    }
  }

  async function loadTrash(): Promise<void> {
    loading.value = true
    forbidden.value = false
    try {
      items.value = await fetchGetDocTrash(spaceId.value)
    } catch (error) {
      items.value = []
      forbidden.value = isHttpError(error) && error.code === 403
    } finally {
      loading.value = false
    }
  }

  async function restore(item: DocTrashItem): Promise<void> {
    restoringId.value = documentIdOf(item)
    try {
      await fetchRestoreDocFromTrash(documentIdOf(item))
      ElMessage.success('已恢复（原目录不存在时恢复到根目录）')
      await loadTrash()
    } catch {
      // 拦截器已提示
    } finally {
      restoringId.value = null
    }
  }

  function openPurgeOne(item: DocTrashItem): void {
    purgeMode.value = 'one'
    purgeTarget.value = item
    confirmName.value = ''
    purgeVisible.value = true
  }

  function openPurgeAll(): void {
    purgeMode.value = 'all'
    purgeTarget.value = null
    confirmName.value = ''
    purgeVisible.value = true
  }

  async function submitPurge(): Promise<void> {
    if (!canConfirmPurge.value) {
      ElMessage.warning('输入的空间名称不一致')
      return
    }
    purging.value = true
    try {
      if (purgeMode.value === 'all') {
        await fetchPurgeDocSpaceTrash(spaceId.value, confirmName.value.trim())
        ElMessage.success('回收站已清空')
      } else if (purgeTarget.value) {
        await fetchPurgeDocDocument(documentIdOf(purgeTarget.value), confirmName.value.trim())
        ElMessage.success('文档已彻底删除')
      }
      purgeVisible.value = false
      await loadTrash()
    } finally {
      purging.value = false
    }
  }

  watch(spaceId, () => {
    void loadSpace()
    void loadTrash()
  })

  onMounted(() => {
    void loadSpace()
    void loadTrash()
  })
</script>
