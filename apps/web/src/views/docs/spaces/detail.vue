<!-- 空间工作台：左侧 280px 懒加载目录树，右侧文档列表 / 文档详情内嵌 -->
<template>
  <div class="p-4">
    <ElCard v-if="spaceError" shadow="never">
      <ElResult
        :status="spaceError === 404 ? '404' : spaceError === 403 ? '403' : 'error'"
        :title="
          spaceError === 404
            ? '空间不存在或已删除'
            : spaceError === 403
              ? '无权访问该空间'
              : '空间加载失败'
        "
        :sub-title="spaceErrorMessage"
      >
        <template #extra>
          <ElButton type="primary" @click="loadSpace">重试</ElButton>
          <ElButton @click="router.push('/docs/spaces')">返回空间列表</ElButton>
        </template>
      </ElResult>
    </ElCard>

    <template v-else>
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <ElButton link @click="router.push('/docs/spaces')">
          <ElIcon class="mr-1"><ArrowLeft /></ElIcon>
          空间列表
        </ElButton>
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <h2 class="truncate text-lg font-semibold">{{ space?.name || '加载中…' }}</h2>
            <ElTag v-if="space?.memberRole" size="small" :type="roleTagType(space.memberRole)">
              {{ roleLabel(space.memberRole) }}
            </ElTag>
            <ElTag v-if="space?.status === 'DISABLED'" size="small" type="info"
              >已停用（只读）</ElTag
            >
          </div>
          <div class="truncate text-xs text-gray-400">
            /{{ space?.slug || '-' }}
            <span class="ml-2">{{ space?.documentCount ?? 0 }} 篇文档</span>
            <span class="ml-2">{{ space?.memberCount ?? 0 }} 位成员</span>
          </div>
        </div>
        <div class="ml-auto flex flex-wrap items-center gap-2">
          <ElButton
            v-auth="'docs:document:create'"
            type="primary"
            @click="openDocDialog(selectedFolderId)"
          >
            新建文档
          </ElButton>
          <ElButton v-auth="'docs:document:create'" :loading="uploading" @click="triggerUpload">
            上传文档
          </ElButton>
          <ElButton v-auth="'docs:folder:create'" @click="openFolderDialog(selectedFolderId)">
            新建目录
          </ElButton>
          <ElButton
            v-auth="'docs:activity:read'"
            @click="router.push(`/docs/spaces/${spaceId}/activity`)"
          >
            变更流
          </ElButton>
          <ElButton
            v-auth="'docs:trash:read'"
            @click="router.push(`/docs/spaces/${spaceId}/trash`)"
          >
            回收站
          </ElButton>
        </div>
      </div>

      <div v-loading="spaceLoading" class="flex flex-col gap-4 lg:flex-row">
        <!-- 左：目录树 280px -->
        <div class="w-full shrink-0 lg:w-[280px]">
          <DocTree
            ref="treeRef"
            :space-id="spaceId"
            :selected-folder-id="selectedFolderId"
            :refresh-key="treeRefreshKey"
            @select-folder="handleSelectFolder"
            @open-document="handleOpenDocument"
            @create-folder="openFolderDialog"
            @create-document="openDocDialog"
          />
        </div>

        <!-- 右：文档详情 或 目录列表 -->
        <div class="min-w-0 flex-1">
          <DocViewer
            v-if="selectedDocumentId"
            :document-id="selectedDocumentId"
            @close="handleCloseDocument"
            @changed="handleDocumentChanged"
          />

          <ElCard v-else shadow="never">
            <template #header>
              <div class="flex flex-wrap items-center gap-2">
                <ElBreadcrumb separator="/">
                  <ElBreadcrumbItem>
                    <ElButton link type="primary" @click="handleSelectFolder(null)"
                      >根目录</ElButton
                    >
                  </ElBreadcrumbItem>
                  <ElBreadcrumbItem v-for="segment in folderSegments" :key="segment">
                    <span class="text-gray-500">{{ segment }}</span>
                  </ElBreadcrumbItem>
                </ElBreadcrumb>
                <div class="ml-auto flex items-center gap-2">
                  <ElInput
                    v-model="query.q"
                    placeholder="在当前目录搜索标题"
                    clearable
                    class="!w-52"
                    @keyup.enter="searchDocuments"
                    @clear="searchDocuments"
                  />
                  <ElButton @click="searchDocuments">查询</ElButton>
                  <ElButton
                    v-auth="'docs:document:create'"
                    type="success"
                    @click="openDocDialog(selectedFolderId)"
                  >
                    新建文档
                  </ElButton>
                  <ElButton
                    v-auth="'docs:document:create'"
                    :loading="uploading"
                    @click="triggerUpload"
                  >
                    上传文档
                  </ElButton>
                </div>
              </div>
            </template>

            <ElTable
              v-loading="documentsLoading"
              :data="documents"
              border
              stripe
              highlight-current-row
              class="cursor-pointer"
              @row-click="handleRowClick"
            >
              <ElTableColumn label="名称" min-width="260">
                <template #default="{ row }">
                  <div class="flex items-center gap-2">
                    <ElIcon><Document /></ElIcon>
                    <span class="truncate">{{ row.name }}.{{ row.ext }}</span>
                  </div>
                </template>
              </ElTableColumn>
              <ElTableColumn label="版本" width="90">
                <template #default="{ row }">
                  <ElTag size="small" effect="plain">V{{ row.currentVersionNo }}</ElTag>
                </template>
              </ElTableColumn>
              <ElTableColumn label="最后修改" width="180">
                <template #default="{ row }">{{ formatDateTime(row.updatedAt) }}</template>
              </ElTableColumn>
              <ElTableColumn label="操作" width="100" fixed="right">
                <template #default="{ row }">
                  <ElButton link type="primary" @click.stop="handleOpenDocument(row.id)"
                    >打开</ElButton
                  >
                </template>
              </ElTableColumn>
            </ElTable>

            <ElEmpty
              v-if="!documentsLoading && !documents.length"
              :description="query.q ? '没有匹配的文档' : '当前目录还没有文档'"
            >
              <ElButton
                v-auth="'docs:document:create'"
                type="primary"
                @click="openDocDialog(selectedFolderId)"
              >
                新建文档
              </ElButton>
            </ElEmpty>

            <div v-if="documentsTotal > 0" class="mt-3 flex justify-end">
              <ElPagination
                v-model:current-page="query.page"
                v-model:page-size="query.size"
                :total="documentsTotal"
                :page-sizes="[10, 20, 50]"
                layout="total, sizes, prev, pager, next"
                @current-change="loadDocuments"
                @size-change="loadDocuments"
              />
            </div>
          </ElCard>
        </div>
      </div>
    </template>

    <!-- 上传文档：共用隐藏 file input，当前目录作为 folderId -->
    <input
      ref="uploadInputRef"
      type="file"
      class="hidden"
      :accept="DOC_UPLOAD_ACCEPT"
      @change="handleUploadFileChange"
    />

    <!-- 新建目录 -->
    <ElDialog v-model="folderDialogVisible" title="新建目录" width="440px">
      <ElForm label-width="80px">
        <ElFormItem label="上级目录">
          <span class="text-sm text-gray-600">{{ parentFolderPath || '根目录' }}</span>
        </ElFormItem>
        <ElFormItem label="名称" required>
          <ElInput
            v-model="folderForm.name"
            maxlength="255"
            placeholder="目录名称"
            @keyup.enter="submitFolder"
          />
        </ElFormItem>
      </ElForm>
      <template #footer>
        <ElButton @click="folderDialogVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="folderSaving" @click="submitFolder">创建</ElButton>
      </template>
    </ElDialog>

    <!-- 新建文档：选目录 + 标题，确认后进入全屏编辑器 -->
    <ElDialog v-model="docDialogVisible" title="新建文档" width="480px">
      <ElForm label-width="80px">
        <ElFormItem label="所属目录">
          <ElTreeSelect
            v-model="docForm.folderId"
            :data="folderTreeOptions"
            node-key="id"
            check-strictly
            clearable
            :loading="folderTreeLoading"
            :props="{ label: 'name', children: 'children' }"
            placeholder="根目录"
            class="w-full"
            @change="handleDocFolderChange"
          />
        </ElFormItem>
        <ElFormItem label="标题" required>
          <ElInput
            v-model="docForm.name"
            maxlength="255"
            placeholder="文档标题（不含扩展名）"
            @keyup.enter="submitDoc"
          />
        </ElFormItem>
        <div class="pl-[80px] text-xs text-gray-400">
          保存后生成 V1；正文使用富文本编辑器撰写，可随时保存新版本。
        </div>
      </ElForm>
      <template #footer>
        <ElButton @click="docDialogVisible = false">取消</ElButton>
        <ElButton type="primary" @click="submitDoc">进入编辑器</ElButton>
      </template>
    </ElDialog>

    <!-- 新建文档编辑器 -->
    <DocEditor
      v-model="editorVisible"
      :space-id="spaceId"
      :folder-id="editorFolderId"
      :folder-path="editorFolderPath"
      :initial-name="editorInitialName"
      @saved="handleCreated"
    />
  </div>
</template>

<script setup lang="ts">
  import { computed, onMounted, reactive, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { ElMessage } from 'element-plus'
  import { ArrowLeft, Document } from '@element-plus/icons-vue'
  import DocTree from '../components/DocTree.vue'
  import DocEditor from '../components/DocEditor.vue'
  import DocViewer from '../components/DocViewer.vue'
  import {
    fetchCreateDocFolder,
    fetchGetDocDocuments,
    fetchGetDocFolders,
    fetchGetDocSpace,
    fetchUploadDocDocument
  } from '@/api/docs'
  import {
    DOC_UPLOAD_ACCEPT,
    fileExtOf,
    formatDateTime,
    isDocUploadExt,
    pathSegments
  } from '../utils'
  import type {
    DocDocumentDetail,
    DocDocumentSummary,
    DocFolder,
    DocSpace,
    DocSpaceMemberRole
  } from '@harness/contracts'
  import { isHttpError } from '@/utils/http/error'

  defineOptions({ name: 'DocsSpaceDetail' })

  interface FolderOption {
    id: string
    name: string
    path: string
    children?: FolderOption[]
  }

  const route = useRoute()
  const router = useRouter()

  const spaceId = computed(() => String(route.params.id || ''))
  const space = ref<DocSpace | null>(null)
  const spaceLoading = ref(false)
  const spaceError = ref<number | null>(null)
  const spaceErrorMessage = ref('')

  const treeRef = ref<InstanceType<typeof DocTree>>()
  const treeRefreshKey = ref(0)
  const selectedFolder = ref<DocFolder | null>(null)
  const selectedFolderId = computed(() => selectedFolder.value?.id ?? null)
  const selectedDocumentId = ref<string | null>(null)

  const documents = ref<DocDocumentSummary[]>([])
  const documentsTotal = ref(0)
  const documentsLoading = ref(false)
  const query = reactive({ q: '', page: 1, size: 20 })

  const folderSegments = computed(() => pathSegments(selectedFolder.value?.path))

  const folderDialogVisible = ref(false)
  const folderSaving = ref(false)
  const folderParentId = ref<string | null>(null)
  const folderForm = reactive({ name: '' })
  const folderPathMap = ref(new Map<string, string>())
  const parentFolderPath = computed(() => {
    if (!folderParentId.value) return ''
    return selectedFolder.value?.path ?? folderPathMap.value.get(folderParentId.value) ?? ''
  })

  const docDialogVisible = ref(false)
  const docForm = reactive<{ name: string; folderId: string | null }>({
    name: '',
    folderId: null
  })
  const folderTreeOptions = ref<FolderOption[]>([])
  const folderTreeLoading = ref(false)

  const editorVisible = ref(false)
  const editorFolderId = ref<string | null>(null)
  const editorFolderPath = ref('')
  const editorInitialName = ref('')

  const uploading = ref(false)
  const uploadInputRef = ref<HTMLInputElement | null>(null)

  function roleLabel(role: DocSpaceMemberRole | null | undefined): string {
    if (role === 'OWNER') return '所有者'
    if (role === 'EDITOR') return '编辑者'
    if (role === 'VIEWER') return '只读'
    return '公开访问'
  }

  function roleTagType(
    role: DocSpaceMemberRole | null | undefined
  ): 'primary' | 'success' | 'info' | 'warning' {
    if (role === 'OWNER') return 'warning'
    if (role === 'EDITOR') return 'success'
    if (role === 'VIEWER') return 'info'
    return 'primary'
  }

  async function loadSpace(): Promise<void> {
    const id = spaceId.value
    if (!id) return
    spaceLoading.value = true
    spaceError.value = null
    spaceErrorMessage.value = ''
    try {
      space.value = await fetchGetDocSpace(id)
    } catch (error) {
      space.value = null
      if (isHttpError(error)) {
        spaceError.value = error.code
        spaceErrorMessage.value = error.message
      } else {
        spaceError.value = 500
        spaceErrorMessage.value = (error as Error)?.message || '未知错误'
      }
    } finally {
      spaceLoading.value = false
    }
  }

  async function loadDocuments(): Promise<void> {
    const id = spaceId.value
    // 路由切走时 route.params.id 会先变空，避免请求 /docs/spaces//documents
    if (!id) return
    documentsLoading.value = true
    try {
      const result = await fetchGetDocDocuments(id, {
        page: query.page,
        size: query.size,
        folderId: selectedFolderId.value ?? undefined,
        q: query.q.trim() || undefined
      })
      documents.value = result.items
      documentsTotal.value = result.meta.total
    } catch {
      documents.value = []
      documentsTotal.value = 0
    } finally {
      documentsLoading.value = false
    }
  }

  function handleSelectFolder(folder: DocFolder | null): void {
    selectedFolder.value = folder
    selectedDocumentId.value = null
    query.page = 1
    query.q = ''
    treeRef.value?.setCurrentFolder(folder?.id ?? null)
    void loadDocuments()
  }

  function handleOpenDocument(id: string): void {
    selectedDocumentId.value = id
  }

  function handleCloseDocument(): void {
    selectedDocumentId.value = null
  }

  function handleRowClick(row: DocDocumentSummary): void {
    handleOpenDocument(row.id)
  }

  async function handleDocumentChanged(): Promise<void> {
    treeRefreshKey.value += 1
    await loadDocuments()
    await loadSpace()
  }

  function searchDocuments(): void {
    query.page = 1
    void loadDocuments()
  }

  function openFolderDialog(parentId: string | null): void {
    folderParentId.value = parentId
    folderForm.name = ''
    folderDialogVisible.value = true
  }

  async function submitFolder(): Promise<void> {
    const name = folderForm.name.trim()
    if (!name) {
      ElMessage.warning('请填写目录名称')
      return
    }
    folderSaving.value = true
    try {
      await fetchCreateDocFolder(spaceId.value, {
        name,
        parentId: folderParentId.value ?? null
      })
      ElMessage.success('目录已创建')
      folderDialogVisible.value = false
      treeRefreshKey.value += 1
    } finally {
      folderSaving.value = false
    }
  }

  async function loadFolderTree(parentId?: string): Promise<FolderOption[]> {
    const folders = await fetchGetDocFolders(spaceId.value, parentId)
    const options: FolderOption[] = []
    for (const folder of folders) {
      folderPathMap.value.set(folder.id, folder.path)
      const children = await loadFolderTree(folder.id)
      options.push({
        id: folder.id,
        name: folder.name,
        path: folder.path,
        children: children.length ? children : undefined
      })
    }
    return options
  }

  async function openDocDialog(folderId: string | null): Promise<void> {
    docForm.name = ''
    docForm.folderId = folderId ?? null
    docDialogVisible.value = true
    if (!folderTreeOptions.value.length) {
      folderTreeLoading.value = true
      try {
        folderTreeOptions.value = await loadFolderTree()
      } catch {
        folderTreeOptions.value = []
      } finally {
        folderTreeLoading.value = false
      }
    }
  }

  function handleDocFolderChange(value: string | null): void {
    docForm.folderId = value ?? null
  }

  function submitDoc(): void {
    const name = docForm.name.trim()
    if (!name) {
      ElMessage.warning('请填写文档标题')
      return
    }
    // 控制字符由后端 DTO 兜底校验，前端只拦截路径分隔符等常见非法字符
    if (/[/\\:*?"<>|]/.test(name)) {
      ElMessage.warning('标题不能包含 / \\ : * ? " < > | 等字符')
      return
    }
    editorFolderId.value = docForm.folderId
    editorFolderPath.value = docForm.folderId
      ? (folderPathMap.value.get(docForm.folderId) ?? '')
      : ''
    editorInitialName.value = name
    docDialogVisible.value = false
    editorVisible.value = true
  }

  async function handleCreated(detail: DocDocumentDetail): Promise<void> {
    treeRefreshKey.value += 1
    await loadDocuments()
    await loadSpace()
    if (detail?.id) {
      selectedDocumentId.value = detail.id
    }
  }

  function triggerUpload(): void {
    if (uploading.value) return
    uploadInputRef.value?.click()
  }

  async function handleUploadFileChange(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    const ext = fileExtOf(file.name)
    if (!isDocUploadExt(ext)) {
      ElMessage.warning(`仅支持 ${DOC_UPLOAD_ACCEPT} 格式`)
      return
    }
    uploading.value = true
    try {
      const detail = await fetchUploadDocDocument(spaceId.value, file, {
        folderId: selectedFolderId.value,
        silent: true
      })
      ElMessage.success(`已上传 ${file.name}`)
      await handleCreated(detail)
    } catch (error) {
      ElMessage.error((error as Error)?.message || '上传失败')
    } finally {
      uploading.value = false
    }
  }

  watch(spaceId, () => {
    selectedFolder.value = null
    selectedDocumentId.value = null
    query.page = 1
    query.q = ''
    folderTreeOptions.value = []
    void loadSpace()
    void loadDocuments()
  })

  onMounted(() => {
    void loadSpace()
    void loadDocuments()
  })
</script>
