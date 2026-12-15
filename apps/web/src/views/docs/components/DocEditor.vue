<!-- 文档编辑器：全屏弹层，复用 ArtWangEditor；保存即版本，409 保留本地输入并提供对比/覆盖 -->
<template>
  <ElDialog
    v-model="visible"
    fullscreen
    :show-close="false"
    :close-on-click-modal="false"
    :before-close="handleBeforeClose"
    class="docs-editor-dialog"
  >
    <template #header>
      <div class="flex flex-col gap-2 pr-2">
        <div class="flex flex-wrap items-center gap-2">
          <ElButton link @click="requestClose">
            <ElIcon class="mr-1"><ArrowLeft /></ElIcon>
            返回
          </ElButton>
          <ElInput
            v-model="title"
            placeholder="文档标题"
            maxlength="255"
            class="docs-editor-title"
          />
          <span class="text-xs text-gray-500">所属：{{ folderPath || '根目录' }}</span>
          <ElTag size="small" type="info" effect="plain">{{ versionHint }}</ElTag>
          <ElTag v-if="dirty" size="small" type="warning" effect="plain">未保存</ElTag>
          <div class="ml-auto flex items-center gap-2">
            <ElButton @click="requestClose">关闭</ElButton>
            <ElButton type="primary" :loading="saving" :disabled="loading" @click="save">
              保存版本
            </ElButton>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-xs text-gray-500">版本说明</span>
          <ElInput
            v-model="message"
            size="small"
            maxlength="1000"
            show-word-limit
            placeholder="例如：补充验收标准"
            class="!w-80"
          />
          <span class="text-xs text-gray-400">
            保存后生成新版本；图片走空间资源上传（≤5MB），插入稳定内部地址。
          </span>
        </div>
      </div>
    </template>

    <div v-loading="loading" class="docs-editor-body">
      <ArtWangEditor
        ref="editorRef"
        v-model="content"
        :height="editorHeight"
        :placeholder="`开始撰写「${title || '未命名文档'}」…`"
        :upload-config="uploadConfig"
      />
    </div>

    <!-- 409 版本冲突：保留本地输入，提供查看差异 / 加载最新 / 覆盖保存 -->
    <ElDialog
      v-model="conflictVisible"
      title="版本冲突（409）"
      width="920px"
      append-to-body
      :close-on-click-modal="false"
    >
      <ElAlert
        type="warning"
        :closable="false"
        show-icon
        title="他人已更新该文档"
        description="你的正文仍保留在编辑器中，不会丢失。可查看差异、加载最新版本，或用本地内容覆盖保存。"
      />
      <div v-if="conflictLatest" class="mt-3 text-sm text-gray-600">
        最新版本：V{{ conflictLatest.version?.versionNo ?? conflictLatest.currentVersionNo }} ·
        {{ conflictLatest.version?.authorName || '-' }} ·
        {{ formatDateTime(conflictLatest.version?.createdAt) }}
        <span v-if="conflictLatest.version?.message">· {{ conflictLatest.version.message }}</span>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <ElButton :loading="conflictCompareLoading" @click="showConflictCompare">
          查看差异
        </ElButton>
        <ElButton @click="reloadLatest">加载最新版本</ElButton>
        <ElButton type="warning" @click="overwriteSave">用本地内容覆盖保存</ElButton>
        <ElButton class="ml-auto" @click="conflictVisible = false">保留我的修改</ElButton>
      </div>

      <ElAlert
        v-if="conflictCompareError"
        class="mt-3"
        type="info"
        :closable="false"
        :title="conflictCompareError"
      />
      <div class="mt-3 max-h-[52vh] overflow-auto">
        <CompareView
          v-if="conflictCompare"
          :result="conflictCompare"
          :loading="conflictCompareLoading"
        />
      </div>
    </ElDialog>
  </ElDialog>
</template>

<script setup lang="ts">
  import { computed, nextTick, onMounted, ref, watch } from 'vue'
  import { ElMessage, ElMessageBox } from 'element-plus'
  import { ArrowLeft } from '@element-plus/icons-vue'
  import CompareView from './CompareView.vue'
  import {
    fetchCompareDocVersions,
    fetchCreateDocDocument,
    fetchGetDocDocument,
    fetchSaveDocVersion,
    fetchUpdateDocDocument,
    isDocDuplicateContent,
    isDocVersionConflict
  } from '@/api/docs'
  import { formatDateTime } from '../utils'
  import type { DocCompareResult, DocDocumentDetail } from '@harness/contracts'

  defineOptions({ name: 'DocsEditor' })

  interface Props {
    modelValue: boolean
    spaceId: string
    folderId?: string | null
    folderPath?: string
    documentId?: string | null
    initialName?: string
  }

  interface EditorExpose {
    setHtml?: (html: string) => void
    getHtml?: () => string
    focus?: () => void
  }

  const props = withDefaults(defineProps<Props>(), {
    folderId: null,
    folderPath: '',
    documentId: null,
    initialName: ''
  })

  const emit = defineEmits<{
    (e: 'update:modelValue', value: boolean): void
    (e: 'saved', detail: DocDocumentDetail): void
  }>()

  const visible = computed({
    get: () => props.modelValue,
    set: (value: boolean) => emit('update:modelValue', value)
  })

  const editorRef = ref<EditorExpose>()
  const loading = ref(false)
  const saving = ref(false)
  const dirty = ref(false)
  const title = ref('')
  const message = ref('')
  const content = ref('')
  const loadedName = ref('')
  const baseVersionId = ref('')
  const baseVersionNo = ref(0)
  const suppressDirty = ref(false)

  const conflictVisible = ref(false)
  const conflictLatest = ref<DocDocumentDetail | null>(null)
  const conflictCompare = ref<DocCompareResult | null>(null)
  const conflictCompareLoading = ref(false)
  const conflictCompareError = ref('')

  const editorHeight = 'calc(100vh - 190px)'

  const uploadConfig = computed(() => ({
    maxFileSize: 5 * 1024 * 1024,
    maxNumberOfFiles: 20,
    server: `/docs/spaces/${props.spaceId}/assets`,
    isCustomUpload: true
  }))

  const versionHint = computed(() => {
    if (loading.value) return '加载中'
    if (!props.documentId) return '保存后生成 V1'
    if (!baseVersionNo.value) return '未加载版本'
    return `当前 V${baseVersionNo.value} · 保存后 V${baseVersionNo.value + 1}`
  })

  watch(content, () => {
    if (!suppressDirty.value && !loading.value) dirty.value = true
  })
  watch(title, () => {
    if (!suppressDirty.value && !loading.value) dirty.value = true
  })
  watch(message, () => {
    if (!suppressDirty.value && !loading.value) dirty.value = true
  })

  watch(
    () => props.modelValue,
    (value) => {
      if (value) void openEditor()
    }
  )

  onMounted(() => {
    if (props.modelValue) void openEditor()
  })

  async function setContent(html: string): Promise<void> {
    suppressDirty.value = true
    content.value = html
    await nextTick()
    editorRef.value?.setHtml?.(html)
    suppressDirty.value = false
    dirty.value = false
  }

  async function openEditor(): Promise<void> {
    loading.value = true
    conflictVisible.value = false
    conflictCompare.value = null
    conflictCompareError.value = ''
    baseVersionId.value = ''
    baseVersionNo.value = 0
    loadedName.value = ''
    title.value = props.initialName || ''
    message.value = props.documentId ? '更新文档' : '新建文档'
    try {
      await setContent('')
      if (props.documentId) {
        const detail = await fetchGetDocDocument(props.documentId)
        title.value = detail.name
        loadedName.value = detail.name
        baseVersionId.value = detail.version?.id ?? detail.currentVersionId ?? ''
        baseVersionNo.value = detail.version?.versionNo ?? detail.currentVersionNo
        message.value = '更新文档'
        await setContent(detail.encoding === 'utf8' ? (detail.content ?? '') : '')
        if (detail.encoding !== 'utf8') {
          ElMessage.warning('该格式暂不支持在线编辑，保存将写入纯文本内容')
        }
      }
    } catch {
      ElMessage.error('文档加载失败')
    } finally {
      loading.value = false
      dirty.value = false
    }
  }

  function validateTitle(): boolean {
    const name = title.value.trim()
    if (!name) {
      ElMessage.warning('请填写文档标题')
      return false
    }
    // 控制字符由后端 DTO 兜底校验，前端只拦截路径分隔符等常见非法字符
    if (/[/\\:*?"<>|]/.test(name)) {
      ElMessage.warning('标题不能包含 / \\ : * ? " < > | 等字符')
      return false
    }
    return true
  }

  async function save(): Promise<void> {
    if (!validateTitle()) return
    saving.value = true
    try {
      if (props.documentId) {
        if (!baseVersionId.value) {
          ElMessage.error('缺少基线版本，请重新打开文档')
          return
        }
        if (title.value.trim() !== loadedName.value) {
          await fetchUpdateDocDocument(
            props.documentId,
            { name: title.value.trim() },
            { silent: true }
          )
          loadedName.value = title.value.trim()
        }
        const version = await fetchSaveDocVersion(
          props.documentId,
          {
            baseVersionId: baseVersionId.value,
            content: content.value,
            message: message.value.trim() || '更新文档'
          },
          { silent: true }
        )
        baseVersionId.value = version.id
        baseVersionNo.value = version.versionNo
        dirty.value = false
        ElMessage.success(`已保存 V${version.versionNo}`)
        const detail = await fetchGetDocDocument(props.documentId)
        emit('saved', detail)
        closeNow()
      } else {
        const detail = await fetchCreateDocDocument(
          props.spaceId,
          {
            folderId: props.folderId ?? null,
            name: title.value.trim(),
            content: content.value,
            message: message.value.trim() || '新建文档'
          },
          { silent: true }
        )
        dirty.value = false
        ElMessage.success(`已创建 V${detail.currentVersionNo}`)
        emit('saved', detail)
        closeNow()
      }
    } catch (error) {
      if (isDocVersionConflict(error)) {
        await openConflict()
      } else if (isDocDuplicateContent(error)) {
        ElMessage.warning('内容与当前版本相同，未生成新版本')
      } else {
        ElMessage.error((error as Error)?.message || '保存失败，请重试')
      }
    } finally {
      saving.value = false
    }
  }

  async function openConflict(): Promise<void> {
    conflictVisible.value = true
    conflictLatest.value = null
    conflictCompare.value = null
    conflictCompareError.value = ''
    if (!props.documentId) return
    try {
      conflictLatest.value = await fetchGetDocDocument(props.documentId)
    } catch {
      ElMessage.error('获取最新版本失败，请稍后重试')
    }
  }

  async function showConflictCompare(): Promise<void> {
    if (!props.documentId || !baseVersionId.value) {
      conflictCompareError.value = '缺少基线版本，无法对比'
      return
    }
    const latestVersionId =
      conflictLatest.value?.version?.id ?? conflictLatest.value?.currentVersionId ?? ''
    if (!latestVersionId) {
      conflictCompareError.value = '未获取到最新版本，无法对比'
      return
    }
    conflictCompareLoading.value = true
    conflictCompareError.value = ''
    try {
      conflictCompare.value = await fetchCompareDocVersions(
        props.documentId,
        baseVersionId.value,
        latestVersionId,
        { silent: true }
      )
    } catch {
      conflictCompareError.value = '版本对比暂不可用，可先加载最新版本或覆盖保存'
    } finally {
      conflictCompareLoading.value = false
    }
  }

  async function reloadLatest(): Promise<void> {
    if (!props.documentId) return
    try {
      const detail = conflictLatest.value ?? (await fetchGetDocDocument(props.documentId))
      conflictLatest.value = detail
      title.value = detail.name
      loadedName.value = detail.name
      baseVersionId.value = detail.version?.id ?? detail.currentVersionId ?? ''
      baseVersionNo.value = detail.version?.versionNo ?? detail.currentVersionNo
      await setContent(detail.encoding === 'utf8' ? (detail.content ?? '') : '')
      conflictVisible.value = false
      ElMessage.info(`已加载最新版本 V${baseVersionNo.value}`)
    } catch {
      ElMessage.error('加载最新版本失败')
    }
  }

  async function overwriteSave(): Promise<void> {
    if (!props.documentId) return
    let latest = conflictLatest.value
    if (!latest) {
      try {
        latest = await fetchGetDocDocument(props.documentId)
      } catch {
        ElMessage.error('获取最新版本失败，请稍后重试')
        return
      }
    }
    conflictLatest.value = latest
    const latestId = latest.version?.id ?? latest.currentVersionId ?? ''
    if (!latestId) {
      ElMessage.error('未获取到最新版本，无法覆盖保存')
      return
    }
    baseVersionId.value = latestId
    baseVersionNo.value = latest.version?.versionNo ?? latest.currentVersionNo
    loadedName.value = latest.name
    conflictVisible.value = false
    await save()
  }

  function closeNow(): void {
    dirty.value = false
    visible.value = false
  }

  async function handleBeforeClose(done: () => void): Promise<void> {
    if (saving.value) return
    if (!dirty.value) {
      done()
      return
    }
    try {
      await ElMessageBox.confirm('有未保存修改，关闭后将丢失。确定关闭？', '提示', {
        type: 'warning',
        confirmButtonText: '关闭并丢弃',
        cancelButtonText: '继续编辑'
      })
      done()
    } catch {
      // 继续编辑
    }
  }

  function requestClose(): void {
    void handleBeforeClose(() => {
      visible.value = false
    })
  }
</script>

<style scoped>
  .docs-editor-title {
    width: 320px;
  }

  .docs-editor-body {
    height: calc(100vh - 150px);
    overflow: hidden;
  }

  :deep(.el-dialog__body) {
    padding-top: 4px;
  }
</style>
