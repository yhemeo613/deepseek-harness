<!-- 文档详情：HTML 沙箱预览、版本侧栏、恢复/下载/删除、版本对比 -->
<template>
  <div v-loading="loading" class="docs-viewer">
    <ElResult
      v-if="errorCode === 403"
      status="403"
      title="无权访问该文档"
      sub-title="请确认已加入空间，或联系管理员开通 docs:document:read"
    >
      <template #extra>
        <ElButton type="primary" @click="loadCurrent()">重试</ElButton>
        <ElButton v-if="showClose" @click="emit('close')">返回</ElButton>
      </template>
    </ElResult>

    <ElResult
      v-else-if="errorCode && errorCode !== 403"
      :status="errorCode === 404 ? '404' : 'error'"
      :title="errorCode === 404 ? '文档不存在或已删除' : '文档加载失败'"
      :sub-title="errorMessage"
    >
      <template #extra>
        <ElButton type="primary" @click="loadCurrent()">重试</ElButton>
        <ElButton v-if="showClose" @click="emit('close')">返回</ElButton>
      </template>
    </ElResult>

    <template v-else-if="currentDetail">
      <div class="flex flex-wrap items-start gap-2">
        <ElButton v-if="showClose" link @click="emit('close')">
          <ElIcon class="mr-1"><ArrowLeft /></ElIcon>
          返回
        </ElButton>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="truncate text-lg font-semibold" :title="currentDetail.path">
              {{ currentDetail.name }}.{{ currentDetail.ext }}
            </h2>
            <ElTag size="small" type="primary" effect="plain"
              >V{{ currentDetail.currentVersionNo }}</ElTag
            >
            <ElTag v-if="currentDetail.status === 'DELETED'" size="small" type="danger"
              >已删除</ElTag
            >
          </div>
          <div class="mt-1 truncate text-xs text-gray-400">{{ currentDetail.path }}</div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <ElButton
            v-if="currentDetail.ext === 'html'"
            v-auth="'docs:document:update'"
            type="primary"
            @click="openEditor"
          >
            编辑
          </ElButton>
          <ElButton
            v-if="currentDetail.ext !== 'html'"
            v-auth="'docs:document:update'"
            type="primary"
            :loading="versionUploading"
            @click="triggerVersionUpload"
          >
            上传新版本
          </ElButton>
          <input
            v-if="currentDetail.ext !== 'html'"
            ref="versionUploadInputRef"
            type="file"
            class="hidden"
            :accept="versionUploadAccept"
            @change="handleVersionFileChange"
          />
          <ElButton
            :disabled="!canDownload"
            @click="downloadVersion(previewVersionId ?? undefined)"
          >
            下载
          </ElButton>
          <ElButton v-auth="'docs:document:delete'" type="danger" plain @click="removeDocument">
            删除
          </ElButton>
        </div>
      </div>

      <ElAlert v-if="isHistoricalPreview" class="mt-3" type="warning" :closable="false" show-icon>
        <template #title>
          正在预览历史版本 V{{ previewDetail?.version?.versionNo }}
          <ElButton link type="primary" size="small" @click="backToCurrent">回到当前版本</ElButton>
        </template>
      </ElAlert>

      <div class="mt-3 flex flex-col gap-4 xl:flex-row">
        <ElCard class="min-w-0 flex-1" shadow="never">
          <ElTabs v-model="activeTab" @tab-change="handleTabChange">
            <ElTabPane label="预览" name="preview">
              <div class="mt-2" v-loading="previewDetailLoading || previewResultLoading">
                <template v-if="previewDetail">
                  <iframe
                    v-if="previewSrcdoc"
                    :srcdoc="previewSrcdoc"
                    class="docs-preview-frame"
                    sandbox=""
                    referrerpolicy="no-referrer"
                    title="文档预览"
                  />
                  <DocPreview
                    v-else-if="previewDetail.ext !== 'html' && isDocUploadExt(previewDetail.ext)"
                    :result="previewResult"
                    :error="previewResultError"
                    :can-download="canDownload"
                    @download="downloadVersion(previewVersionId ?? undefined)"
                  />
                  <ElEmpty
                    v-else-if="previewDetail.ext === 'html'"
                    description="该版本没有可预览的 HTML 内容"
                  >
                    <ElButton
                      :disabled="!canDownload"
                      @click="downloadVersion(previewVersionId ?? undefined)"
                    >
                      下载查看
                    </ElButton>
                  </ElEmpty>
                  <ElEmpty v-else description="该格式暂不支持在线预览">
                    <ElButton
                      :disabled="!canDownload"
                      @click="downloadVersion(previewVersionId ?? undefined)"
                    >
                      下载查看
                    </ElButton>
                  </ElEmpty>
                </template>
                <ElSkeleton v-else :rows="8" animated />
              </div>
            </ElTabPane>

            <ElTabPane label="版本对比" name="compare">
              <div class="mt-2">
                <div class="mb-3 flex flex-wrap items-center gap-2">
                  <ElSelect v-model="compareFrom" placeholder="旧版本" class="!w-64" filterable>
                    <ElOption
                      v-for="version in versionOptions"
                      :key="version.id"
                      :label="versionOptionLabel(version)"
                      :value="version.id"
                    />
                  </ElSelect>
                  <span class="text-gray-400">→</span>
                  <ElSelect v-model="compareTo" placeholder="新版本" class="!w-64" filterable>
                    <ElOption
                      v-for="version in versionOptions"
                      :key="version.id"
                      :label="versionOptionLabel(version)"
                      :value="version.id"
                    />
                  </ElSelect>
                  <ElButton
                    type="primary"
                    :loading="compareLoading"
                    :disabled="!canCompare"
                    @click="runCompare"
                  >
                    开始对比
                  </ElButton>
                  <span v-if="!versionOptions.length" class="text-xs text-gray-400">
                    暂无版本可对比
                  </span>
                </div>
                <CompareView
                  :result="compareResult"
                  :loading="compareLoading"
                  :error="compareError"
                  :document-id="documentId"
                />
              </div>
            </ElTabPane>

            <ElTabPane label="评论" name="comments">
              <div class="mt-2">
                <CommentPanel :document-id="documentId" />
              </div>
            </ElTabPane>

            <ElTabPane label="评审" name="review">
              <div class="mt-2">
                <ReviewPanel
                  :document-id="documentId"
                  :current-version="currentDetail.version"
                  @changed="handleReviewChanged"
                />
              </div>
            </ElTabPane>
          </ElTabs>
        </ElCard>

        <ElCard class="w-full shrink-0 xl:w-[300px]" shadow="never" body-class="docs-version-body">
          <template #header>
            <div class="flex items-center justify-between">
              <span class="text-sm font-medium">版本历史</span>
              <ElTag size="small" type="info" effect="plain">{{ versionsTotal }} 个版本</ElTag>
            </div>
          </template>

          <ElSkeleton v-if="versionsLoading" :rows="5" animated />
          <ElEmpty v-else-if="!versions.length" description="暂无版本" />
          <div v-else class="docs-version-list">
            <div
              v-for="version in versions"
              :key="version.id"
              class="docs-version-item"
              :class="{
                'is-active': previewVersionId === version.id,
                'is-current': version.id === currentDetail.version?.id
              }"
              @click="previewVersion(version)"
            >
              <div class="flex items-center gap-2">
                <span class="text-sm font-medium">V{{ version.versionNo }}</span>
                <ElTag v-if="version.id === currentDetail.version?.id" size="small" type="primary">
                  当前
                </ElTag>
                <ElTag v-else size="small" effect="plain" :type="versionActionTag(version.action)">
                  {{ versionActionLabel(version.action) }}
                </ElTag>
                <span class="ml-auto text-xs text-gray-400">{{
                  formatDateTime(version.createdAt)
                }}</span>
              </div>
              <div class="mt-1 truncate text-xs text-gray-500" :title="version.message">
                {{ version.message || '（无说明）' }}
              </div>
              <div v-if="changeSummary(version)" class="mt-1 text-xs text-primary">
                {{ changeSummary(version) }}
              </div>
              <div class="mt-1 flex items-center gap-2 text-xs text-gray-400">
                <span class="truncate">{{ version.authorName || '-' }}</span>
                <span class="ml-auto flex items-center gap-1">
                  <ElButton
                    v-auth="'docs:document:download'"
                    link
                    size="small"
                    @click.stop="downloadVersion(version.id)"
                  >
                    下载
                  </ElButton>
                  <ElButton
                    v-if="version.id !== currentDetail.version?.id"
                    v-auth="'docs:version:restore'"
                    link
                    size="small"
                    type="warning"
                    @click.stop="restoreVersion(version)"
                  >
                    恢复
                  </ElButton>
                </span>
              </div>
            </div>
          </div>
          <div
            v-if="versionsTotal > versions.length"
            class="mt-2 text-center text-xs text-gray-400"
          >
            仅显示最近 {{ versions.length }} 个版本
          </div>
        </ElCard>
      </div>

      <DocEditor
        v-model="editorVisible"
        :space-id="currentDetail.spaceId"
        :document-id="currentDetail.id"
        :folder-path="folderPath"
        @saved="handleEdited"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
  import { computed, onMounted, ref, watch } from 'vue'
  import { ElMessage, ElMessageBox } from 'element-plus'
  import { ArrowLeft } from '@element-plus/icons-vue'
  import CompareView from './CompareView.vue'
  import CommentPanel from './CommentPanel.vue'
  import ReviewPanel from './ReviewPanel.vue'
  import DocPreview from './DocPreview.vue'
  import DocEditor from './DocEditor.vue'
  import {
    fetchCompareDocVersions,
    fetchDeleteDocDocument,
    fetchDownloadDocDocument,
    fetchGetDocDocument,
    fetchGetDocPreview,
    fetchGetDocVersions,
    fetchRestoreDocVersion,
    fetchUploadDocVersion,
    isDocDuplicateContent,
    isDocVersionConflict
  } from '@/api/docs'
  import {
    DOC_UPLOAD_ACCEPT,
    documentFileName,
    downloadBlob,
    fileExtOf,
    formatDateTime,
    isDocUploadExt,
    pathSegments
  } from '../utils'
  import type {
    DocCompareResult,
    DocDocumentDetail,
    DocPreviewResult,
    DocVersion,
    DocVersionAction
  } from '@harness/contracts'
  import { isHttpError } from '@/utils/http/error'

  defineOptions({ name: 'DocsViewer' })

  interface Props {
    documentId: string
    showClose?: boolean
    /** 从搜索历史命中进入时，自动预览该版本并预置对比 */
    initialVersionNo?: number
  }

  const props = withDefaults(defineProps<Props>(), {
    showClose: true,
    initialVersionNo: 0
  })

  const emit = defineEmits<{
    (e: 'close'): void
    (e: 'changed'): void
  }>()

  const loading = ref(false)
  const errorCode = ref<number | null>(null)
  const errorMessage = ref('')
  const currentDetail = ref<DocDocumentDetail | null>(null)
  const previewDetail = ref<DocDocumentDetail | null>(null)
  const previewDetailLoading = ref(false)
  const previewVersionId = ref<string | null>(null)
  const initialVersionApplied = ref(false)
  const activeTab = ref<'preview' | 'compare' | 'comments' | 'review'>('preview')

  const previewResult = ref<DocPreviewResult | null>(null)
  const previewResultLoading = ref(false)
  const previewResultError = ref('')
  let previewRequestSeq = 0

  const versionUploading = ref(false)
  const versionUploadInputRef = ref<HTMLInputElement | null>(null)

  const versions = ref<DocVersion[]>([])
  const versionsTotal = ref(0)
  const versionsLoading = ref(false)

  const compareFrom = ref('')
  const compareTo = ref('')
  const compareLoading = ref(false)
  const compareResult = ref<DocCompareResult | null>(null)
  const compareError = ref('')

  const editorVisible = ref(false)

  const isHistoricalPreview = computed(
    () =>
      !!previewVersionId.value &&
      !!currentDetail.value &&
      previewVersionId.value !== currentDetail.value.version?.id
  )

  const canDownload = computed(() => !!currentDetail.value)

  const versionUploadAccept = computed(() =>
    currentDetail.value?.ext ? `.${currentDetail.value.ext}` : DOC_UPLOAD_ACCEPT
  )

  const canCompare = computed(
    () => !!compareFrom.value && !!compareTo.value && compareFrom.value !== compareTo.value
  )

  const folderPath = computed(() => {
    if (!currentDetail.value) return ''
    const segments = pathSegments(currentDetail.value.path)
    segments.pop()
    return segments.join('/')
  })

  const previewSrcdoc = computed(() => {
    const detail = previewDetail.value
    if (!detail || detail.ext !== 'html' || detail.encoding !== 'utf8' || !detail.content) {
      return ''
    }
    return `<!doctype html><html><head><meta charset="utf-8" /><base target="_blank" />
<style>
  body { margin: 16px; color: #303133; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; line-height: 1.75; font-size: 14px; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; width: 100%; }
  table td, table th { border: 1px solid #dcdfe6; padding: 6px 8px; }
  pre, code { background: #f5f7fa; border-radius: 4px; }
  pre { padding: 10px; overflow: auto; }
  blockquote { margin: 0; padding-left: 12px; border-left: 3px solid #dcdfe6; color: #606266; }
</style></head><body>${detail.content}</body></html>`
  })

  const versionOptions = computed(() => versions.value)

  function versionOptionLabel(version: DocVersion): string {
    return `V${version.versionNo} · ${version.authorName || '-'} · ${formatDateTime(version.createdAt)}`
  }

  function changeSummary(version: DocVersion): string {
    return version.changeStat?.summary ?? ''
  }

  function versionActionLabel(action: DocVersionAction): string {
    if (action === 'CREATE') return '新建'
    if (action === 'RESTORE') return '恢复'
    if (action === 'UPLOAD') return '上传'
    return '更新'
  }

  function versionActionTag(action: DocVersionAction): 'success' | 'warning' | 'info' | 'primary' {
    if (action === 'CREATE') return 'success'
    if (action === 'RESTORE') return 'warning'
    if (action === 'UPLOAD') return 'info'
    return 'primary'
  }

  async function loadDocPreview(versionId: string | null): Promise<void> {
    const detail = previewDetail.value
    const ext = detail?.ext
    const seq = ++previewRequestSeq
    previewResult.value = null
    previewResultError.value = ''
    if (!detail || ext === 'html' || !isDocUploadExt(ext)) {
      previewResultLoading.value = false
      return
    }
    previewResultLoading.value = true
    try {
      const result = await fetchGetDocPreview(props.documentId, versionId ?? undefined, {
        silent: true
      })
      if (seq !== previewRequestSeq) return
      previewResult.value = result
    } catch (error) {
      if (seq !== previewRequestSeq) return
      previewResult.value = null
      previewResultError.value = (error as Error)?.message || '预览加载失败，请下载后查看完整文件'
    } finally {
      if (seq === previewRequestSeq) previewResultLoading.value = false
    }
  }

  async function loadCurrent(silent = false): Promise<void> {
    if (!props.documentId) return
    loading.value = !silent
    errorCode.value = null
    errorMessage.value = ''
    try {
      const detail = await fetchGetDocDocument(props.documentId)
      currentDetail.value = detail
      previewDetail.value = detail
      previewVersionId.value = detail.version?.id ?? null
      void loadDocPreview(detail.version?.id ?? null)
      await loadVersions()
      if (!initialVersionApplied.value && props.initialVersionNo > 0) {
        initialVersionApplied.value = true
        const target = versions.value.find(
          (version) => version.versionNo === props.initialVersionNo
        )
        if (target) {
          compareFrom.value = target.id
          compareTo.value = detail.version?.id ?? ''
          await previewVersion(target)
        }
      }
    } catch (error) {
      currentDetail.value = null
      previewRequestSeq += 1
      previewResult.value = null
      previewResultError.value = ''
      previewResultLoading.value = false
      if (isHttpError(error)) {
        errorCode.value = error.code
        errorMessage.value = error.message
      } else {
        errorCode.value = 500
        errorMessage.value = (error as Error)?.message || '未知错误'
      }
    } finally {
      loading.value = false
    }
  }

  async function loadVersions(): Promise<void> {
    versionsLoading.value = true
    try {
      const result = await fetchGetDocVersions(props.documentId, 1, 100)
      versions.value = result.items
      versionsTotal.value = result.meta.total
      if (!compareTo.value && result.items.length) {
        compareTo.value = result.items[0].id
      }
      if (!compareFrom.value && result.items.length > 1) {
        compareFrom.value = result.items[1].id
      }
    } catch {
      versions.value = []
      versionsTotal.value = 0
    } finally {
      versionsLoading.value = false
    }
  }

  async function previewVersion(version: DocVersion): Promise<void> {
    activeTab.value = 'preview'
    if (currentDetail.value?.version?.id === version.id) {
      backToCurrent()
      return
    }
    previewDetailLoading.value = true
    try {
      previewDetail.value = await fetchGetDocDocument(props.documentId, version.id)
      previewVersionId.value = version.id
      await loadDocPreview(version.id)
    } catch {
      ElMessage.error('历史版本加载失败')
    } finally {
      previewDetailLoading.value = false
    }
  }

  function backToCurrent(): void {
    previewDetail.value = currentDetail.value
    previewVersionId.value = currentDetail.value?.version?.id ?? null
    void loadDocPreview(currentDetail.value?.version?.id ?? null)
  }

  function handleTabChange(name: string | number): void {
    if (name === 'compare' && canCompare.value && !compareResult.value) {
      void runCompare()
    }
  }

  async function runCompare(): Promise<void> {
    if (!canCompare.value) {
      ElMessage.warning('请选择两个不同版本')
      return
    }
    compareLoading.value = true
    compareError.value = ''
    compareResult.value = null
    try {
      compareResult.value = await fetchCompareDocVersions(
        props.documentId,
        compareFrom.value,
        compareTo.value,
        { silent: true }
      )
    } catch (error) {
      compareError.value =
        (error as Error)?.message || '版本对比暂不可用，请稍后重试（后端对比接口可能尚未就绪）'
    } finally {
      compareLoading.value = false
    }
  }

  async function downloadVersion(versionId?: string): Promise<void> {
    if (!currentDetail.value) return
    try {
      const blob = await fetchDownloadDocDocument(props.documentId, versionId)
      downloadBlob(blob, documentFileName(currentDetail.value.name, currentDetail.value.ext))
      ElMessage.success('已开始下载')
    } catch {
      ElMessage.error('下载失败')
    }
  }

  async function restoreVersion(version: DocVersion): Promise<void> {
    if (!currentDetail.value?.version?.id) {
      ElMessage.error('缺少当前版本信息，无法恢复')
      return
    }
    try {
      await ElMessageBox.confirm(
        `将 V${version.versionNo} 的内容恢复为新版本（历史版本保留）。是否继续？`,
        '恢复版本',
        { type: 'warning', confirmButtonText: '恢复', cancelButtonText: '取消' }
      )
    } catch {
      return
    }
    try {
      const restored = await fetchRestoreDocVersion(
        props.documentId,
        {
          baseVersionId: currentDetail.value.version.id,
          versionId: version.id,
          message: `恢复至 V${version.versionNo}`
        },
        { silent: true }
      )
      ElMessage.success(`已恢复并生成 V${restored.versionNo}`)
      await loadCurrent(true)
      emit('changed')
    } catch (error) {
      if (isDocVersionConflict(error)) {
        try {
          await ElMessageBox.confirm(
            '恢复时检测到他人已更新（409）。是否重新加载最新版本后再操作？',
            '版本冲突',
            { type: 'warning', confirmButtonText: '重新加载', cancelButtonText: '取消' }
          )
          await loadCurrent(true)
        } catch {
          // 保留当前界面
        }
        return
      }
      ElMessage.error((error as Error)?.message || '恢复失败')
    }
  }

  async function removeDocument(): Promise<void> {
    if (!currentDetail.value) return
    try {
      await ElMessageBox.confirm(
        `删除《${currentDetail.value.name}》后将进入回收站，30 天内可恢复。是否继续？`,
        '删除文档',
        { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
      )
    } catch {
      return
    }
    try {
      await fetchDeleteDocDocument(props.documentId)
      ElMessage.success('已移入回收站')
      emit('changed')
      emit('close')
    } catch {
      // 拦截器已提示
    }
  }

  function openEditor(): void {
    // 保存后 currentDetail 会静默刷新，加载完成前不要以空 documentId 打开编辑器
    if (!currentDetail.value) {
      ElMessage.warning('文档加载中，请稍后重试')
      return
    }
    editorVisible.value = true
  }

  async function handleEdited(): Promise<void> {
    await loadCurrent(true)
    emit('changed')
  }

  function handleReviewChanged(): void {
    emit('changed')
  }

  function triggerVersionUpload(): void {
    if (versionUploading.value) return
    versionUploadInputRef.value?.click()
  }

  async function handleVersionFileChange(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    const ext = fileExtOf(file.name)
    if (!isDocUploadExt(ext)) {
      ElMessage.warning(`仅支持 ${DOC_UPLOAD_ACCEPT} 格式`)
      return
    }
    if (currentDetail.value?.ext && ext !== currentDetail.value.ext.toLowerCase()) {
      ElMessage.warning(`新版本文件类型必须为 .${currentDetail.value.ext}`)
      return
    }
    const baseVersionId = currentDetail.value?.version?.id
    if (!baseVersionId) {
      ElMessage.error('缺少当前版本信息，无法上传')
      return
    }
    versionUploading.value = true
    try {
      const version = await fetchUploadDocVersion(
        props.documentId,
        file,
        { baseVersionId, message: `上传 ${file.name}` },
        { silent: true }
      )
      ElMessage.success(`已上传新版本 V${version.versionNo}`)
      await loadCurrent(true)
      emit('changed')
    } catch (error) {
      if (isDocVersionConflict(error)) {
        try {
          await ElMessageBox.confirm(
            '上传时检测到他人已更新（409）。是否重新加载最新版本后再操作？',
            '版本冲突',
            { type: 'warning', confirmButtonText: '重新加载', cancelButtonText: '取消' }
          )
          await loadCurrent(true)
        } catch {
          // 保留当前界面
        }
        return
      }
      if (isDocDuplicateContent(error)) {
        ElMessage.warning('内容与当前版本相同，未生成新版本')
        return
      }
      ElMessage.error((error as Error)?.message || '上传失败')
    } finally {
      versionUploading.value = false
    }
  }

  watch(
    () => props.documentId,
    () => {
      initialVersionApplied.value = false
      previewRequestSeq += 1
      previewResult.value = null
      previewResultError.value = ''
      previewResultLoading.value = false
      compareResult.value = null
      compareError.value = ''
      compareFrom.value = ''
      compareTo.value = ''
      void loadCurrent()
    }
  )

  onMounted(() => {
    void loadCurrent()
  })

  // 供父组件在树/列表变更后刷新
  defineExpose({ reload: () => loadCurrent(true) })
</script>

<style scoped>
  .docs-preview-frame {
    width: 100%;
    height: calc(100vh - 320px);
    min-height: 420px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    background: #fff;
  }

  .docs-version-list {
    max-height: calc(100vh - 260px);
    overflow: auto;
  }

  .docs-version-item {
    padding: 8px 10px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
    cursor: pointer;
    transition: border-color 0.15s ease;
  }

  .docs-version-item + .docs-version-item {
    margin-top: 8px;
  }

  .docs-version-item:hover {
    border-color: var(--el-color-primary);
  }

  .docs-version-item.is-active {
    background: var(--el-fill-color-light);
    border-color: var(--el-color-primary);
  }

  .docs-version-item.is-current {
    border-left: 3px solid var(--el-color-primary);
  }
</style>
