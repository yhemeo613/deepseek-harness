<!-- 文档管理（P3-418）：容量统计、运维任务与功能开关 -->
<template>
  <div class="p-4">
    <div class="mb-4 flex flex-wrap items-end gap-3">
      <div>
        <h2 class="text-lg font-semibold">文档管理</h2>
        <p class="mt-1 text-sm text-gray-500">
          查看文档平台容量与对象数量，手动触发索引/清理任务，并配置功能开关。
        </p>
      </div>
      <div class="ml-auto flex items-center gap-2">
        <ElButton link type="primary" @click="router.push('/docs/spaces')">← 文档空间</ElButton>
        <ElButton :loading="loading" @click="loadAll">刷新</ElButton>
      </div>
    </div>

    <ElCard v-if="forbidden" shadow="never">
      <ElResult
        status="403"
        title="无权访问文档管理"
        sub-title="请联系管理员开通 docs:admin:read 权限"
      >
        <template #extra>
          <ElButton type="primary" @click="loadAll">重试</ElButton>
        </template>
      </ElResult>
    </ElCard>

    <div v-else v-loading="loading" class="space-y-4">
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ElCard v-for="card in statCards" :key="card.label" shadow="never">
          <div class="text-sm text-gray-500">{{ card.label }}</div>
          <div class="mt-2 text-2xl font-semibold text-gray-800">{{ card.value }}</div>
          <div class="mt-1 text-xs text-gray-400">{{ card.hint }}</div>
        </ElCard>
      </div>

      <ElCard shadow="never">
        <template #header>
          <span class="text-sm font-medium">容量与对象</span>
        </template>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div class="rounded-lg bg-gray-50 p-4">
            <div class="text-xs text-gray-500">存储占用（doc_blob.size 之和）</div>
            <div class="mt-1 text-xl font-semibold text-gray-800">
              {{ formatBytes(stats.storageBytes) }}
            </div>
          </div>
          <div class="rounded-lg bg-gray-50 p-4">
            <div class="text-xs text-gray-500">内容 Blob</div>
            <div class="mt-1 text-xl font-semibold text-gray-800">{{ stats.blobs }}</div>
          </div>
          <div class="rounded-lg bg-gray-50 p-4">
            <div class="text-xs text-gray-500">图片资产</div>
            <div class="mt-1 text-xl font-semibold text-gray-800">{{ stats.assets }}</div>
          </div>
        </div>
      </ElCard>

      <ElCard shadow="never">
        <template #header>
          <div class="flex items-center justify-between">
            <span class="text-sm font-medium">运维任务</span>
            <span class="text-xs text-gray-400">操作需 docs:admin:update，执行记录写入审计</span>
          </div>
        </template>

        <div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div class="flex flex-col rounded-lg border border-gray-100 p-4">
            <div class="text-sm font-medium text-gray-800">重放搜索索引</div>
            <p class="mt-1 flex-1 text-xs leading-5 text-gray-500">
              补齐历史版本索引；新增/编辑已自动同步，仅在索引缺失或升级提取器后使用。
            </p>
            <ElAlert
              v-if="reindexResult"
              class="mt-3"
              type="success"
              :closable="false"
              show-icon
              :title="`扫描 ${reindexResult.scanned}，更新 ${reindexResult.indexed}，跳过 ${reindexResult.skipped}`"
            />
            <ElButton
              v-auth="'docs:admin:update'"
              class="mt-3"
              type="primary"
              plain
              :loading="reindexing"
              @click="runReindex"
            >
              重放索引
            </ElButton>
          </div>

          <div class="flex flex-col rounded-lg border border-gray-100 p-4">
            <div class="text-sm font-medium text-gray-800">清理到期回收站</div>
            <p class="mt-1 flex-1 text-xs leading-5 text-gray-500">
              彻底删除 purgeAt 已到期的回收站文档；默认删除后保留 30 天，不可恢复。
            </p>
            <ElAlert
              v-if="purgeResult"
              class="mt-3"
              type="success"
              :closable="false"
              show-icon
              :title="`清理 ${purgeResult.purged} 篇，扫描 ${purgeResult.scanned} 篇，失败 ${purgeResult.failed} 篇`"
            />
            <ElButton
              v-auth="'docs:admin:update'"
              class="mt-3"
              type="danger"
              plain
              :loading="purging"
              @click="runPurgeExpired"
            >
              清理到期回收站
            </ElButton>
          </div>

          <div class="flex flex-col rounded-lg border border-gray-100 p-4">
            <div class="text-sm font-medium text-gray-800">孤儿 Blob 清理</div>
            <p class="mt-1 flex-1 text-xs leading-5 text-gray-500">
              扫描没有任何版本引用且 refCount≤0 的 blob。先 dry-run 查看候选，确认后再删除数据库行。
            </p>
            <ElAlert
              v-if="orphanResult"
              class="mt-3"
              :type="orphanResult.candidates > 0 ? 'warning' : 'success'"
              :closable="false"
              show-icon
              :title="orphanResultText"
            />
            <div class="mt-3 flex flex-wrap gap-2">
              <ElButton
                v-auth="'docs:admin:update'"
                plain
                :loading="scanningOrphans"
                @click="scanOrphans"
              >
                扫描（dry-run）
              </ElButton>
              <ElButton
                v-if="orphanResult && orphanResult.candidates > 0"
                v-auth="'docs:admin:update'"
                type="danger"
                :loading="cleaningOrphans"
                @click="executeCleanupOrphans"
              >
                确认删除 {{ orphanResult.candidates }} 个
              </ElButton>
            </div>
          </div>
        </div>
      </ElCard>

      <ElCard shadow="never">
        <template #header>
          <div class="flex items-center justify-between">
            <span class="text-sm font-medium">功能开关</span>
            <span class="text-xs text-gray-400">存于 Redis，保存后立即生效（不落库）</span>
          </div>
        </template>

        <ElForm label-width="140px" class="max-w-2xl">
          <ElFormItem label="历史版本检索">
            <div class="flex flex-col gap-1">
              <ElSwitch v-model="settings.historySearchEnabled" :disabled="!canUpdate" />
              <span class="text-xs text-gray-400">关闭后全文检索仅返回当前版本</span>
            </div>
          </ElFormItem>
          <ElFormItem label="图片上传">
            <div class="flex flex-col gap-1">
              <ElSwitch v-model="settings.imageUploadEnabled" :disabled="!canUpdate" />
              <span class="text-xs text-gray-400">关闭后富文本编辑器不能上传图片</span>
            </div>
          </ElFormItem>
          <ElFormItem label="上传上限">
            <div class="flex items-center gap-2">
              <ElInputNumber
                v-model="settings.maxUploadMb"
                :min="1"
                :max="200"
                :disabled="!canUpdate"
              />
              <span class="text-sm text-gray-500">MB</span>
            </div>
          </ElFormItem>
          <ElFormItem v-if="canUpdate">
            <ElButton type="primary" :loading="savingSettings" @click="saveSettings">
              保存设置
            </ElButton>
          </ElFormItem>
        </ElForm>
      </ElCard>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { computed, onMounted, reactive, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { ElMessage, ElMessageBox } from 'element-plus'
  import type { DocAdminSettings, DocAdminStats } from '@harness/contracts'
  import {
    fetchCleanupDocsOrphanBlobs,
    fetchGetDocsAdminSettings,
    fetchGetDocsAdminStats,
    fetchPurgeExpiredDocs,
    fetchReindexDocsSearch,
    fetchUpdateDocsAdminSettings,
    type DocsCleanupOrphansResult,
    type DocsPurgeExpiredResult,
    type DocsReindexResult
  } from '@/api/docs-admin'
  import { useUserStore } from '@/store/modules/user'
  import { isHttpError } from '@/utils/http/error'

  defineOptions({ name: 'DocsAdmin' })

  const router = useRouter()
  const userStore = useUserStore()

  const loading = ref(false)
  const forbidden = ref(false)
  const stats = reactive<DocAdminStats>({
    spaces: 0,
    documents: 0,
    versions: 0,
    trashDocuments: 0,
    assets: 0,
    blobs: 0,
    storageBytes: 0
  })

  const settings = reactive<DocAdminSettings>({
    historySearchEnabled: true,
    imageUploadEnabled: true,
    maxUploadMb: 50
  })
  const savingSettings = ref(false)

  const reindexing = ref(false)
  const reindexResult = ref<DocsReindexResult | null>(null)
  const purging = ref(false)
  const purgeResult = ref<DocsPurgeExpiredResult | null>(null)
  const scanningOrphans = ref(false)
  const cleaningOrphans = ref(false)
  const orphanResult = ref<DocsCleanupOrphansResult | null>(null)

  const canUpdate = computed(() => {
    const granted = new Set<string>([
      ...(userStore.info?.permissions ?? []),
      ...(userStore.info?.buttons ?? [])
    ])
    return granted.has('docs:admin:update')
  })

  const statCards = computed(() => [
    { label: '空间', value: stats.spaces, hint: '未删除的空间' },
    { label: '文档', value: stats.documents, hint: '状态为 ACTIVE 的文档' },
    { label: '版本', value: stats.versions, hint: '含历史版本' },
    { label: '回收站', value: stats.trashDocuments, hint: '待清理/恢复的文档' }
  ])

  const orphanResultText = computed(() => {
    const result = orphanResult.value
    if (!result) return ''
    if (result.deleted !== undefined) {
      return `已删除 ${result.deleted} 个孤儿 blob，释放 ${formatBytes(result.bytes)}`
    }
    if (result.candidates === 0) return '未发现孤儿 blob'
    return `发现 ${result.candidates} 个候选，占用 ${formatBytes(result.bytes)}（尚未删除）`
  })

  function formatBytes(bytes: number): string {
    if (!bytes || bytes <= 0) return '0 B'
    const units = ['B', 'KB', 'MB', 'GB', 'TB']
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
    const value = bytes / 1024 ** index
    return `${index === 0 ? value : value.toFixed(2)} ${units[index]}`
  }

  async function loadAll(): Promise<void> {
    loading.value = true
    forbidden.value = false
    try {
      const [nextStats, nextSettings] = await Promise.all([
        fetchGetDocsAdminStats(),
        fetchGetDocsAdminSettings()
      ])
      Object.assign(stats, nextStats)
      Object.assign(settings, nextSettings)
    } catch (error) {
      forbidden.value = isHttpError(error) && error.code === 403
    } finally {
      loading.value = false
    }
  }

  async function runReindex(): Promise<void> {
    reindexing.value = true
    try {
      reindexResult.value = await fetchReindexDocsSearch()
      ElMessage.success(
        `索引重放完成：更新 ${reindexResult.value.indexed}，跳过 ${reindexResult.value.skipped}`
      )
    } catch {
      // 请求层已提示错误
    } finally {
      reindexing.value = false
    }
  }

  async function runPurgeExpired(): Promise<void> {
    try {
      await ElMessageBox.confirm(
        '将彻底删除所有已到期的回收站文档，删除后不可恢复。确定继续？',
        '清理到期回收站',
        {
          type: 'warning',
          confirmButtonText: '确认清理',
          cancelButtonText: '取消'
        }
      )
    } catch {
      return
    }

    purging.value = true
    try {
      purgeResult.value = await fetchPurgeExpiredDocs()
      ElMessage.success(`已清理 ${purgeResult.value.purged} 篇到期文档`)
    } catch {
      // 请求层已提示错误
    } finally {
      purging.value = false
    }
  }

  async function scanOrphans(): Promise<void> {
    scanningOrphans.value = true
    try {
      orphanResult.value = await fetchCleanupDocsOrphanBlobs(true)
      if (orphanResult.value.candidates === 0) {
        ElMessage.info('未发现孤儿 blob')
      }
    } catch {
      // 请求层已提示错误
    } finally {
      scanningOrphans.value = false
    }
  }

  async function executeCleanupOrphans(): Promise<void> {
    const candidates = orphanResult.value?.candidates ?? 0
    if (candidates === 0) return

    try {
      await ElMessageBox.confirm(
        `将删除 ${candidates} 个无引用的 blob 数据库记录（对象存储文件暂不删除）。确定继续？`,
        '清理孤儿 Blob',
        {
          type: 'warning',
          confirmButtonText: '确认删除',
          cancelButtonText: '取消'
        }
      )
    } catch {
      return
    }

    cleaningOrphans.value = true
    try {
      orphanResult.value = await fetchCleanupDocsOrphanBlobs(false)
      ElMessage.success(`已删除 ${orphanResult.value.deleted ?? 0} 个孤儿 blob`)
      await loadAll()
    } catch {
      // 请求层已提示错误
    } finally {
      cleaningOrphans.value = false
    }
  }

  async function saveSettings(): Promise<void> {
    savingSettings.value = true
    try {
      const next = await fetchUpdateDocsAdminSettings({
        historySearchEnabled: settings.historySearchEnabled,
        imageUploadEnabled: settings.imageUploadEnabled,
        maxUploadMb: settings.maxUploadMb
      })
      Object.assign(settings, next)
      ElMessage.success('功能开关已保存')
    } catch {
      // 请求层已提示错误
    } finally {
      savingSettings.value = false
    }
  }

  onMounted(() => {
    void loadAll()
  })
</script>
