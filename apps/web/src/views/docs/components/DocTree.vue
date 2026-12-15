<!-- 空间目录树：ElTree 懒加载，目录与文档混排；空目录保留节点 -->
<template>
  <ElCard class="docs-tree-card" shadow="never">
    <template #header>
      <div class="flex items-center gap-2">
        <span class="text-sm font-medium">目录</span>
        <ElButton link type="primary" size="small" @click="resetRoot">根目录</ElButton>
        <div class="ml-auto flex items-center gap-1">
          <ElButton
            v-auth="'docs:folder:create'"
            link
            type="primary"
            size="small"
            @click="emit('create-folder', selectedFolderId ?? null)"
          >
            新建目录
          </ElButton>
          <ElButton
            v-auth="'docs:document:create'"
            link
            type="success"
            size="small"
            @click="emit('create-document', selectedFolderId ?? null)"
          >
            新建文档
          </ElButton>
        </div>
      </div>
    </template>

    <div v-loading="loading" class="docs-tree-panel">
      <ElTree
        ref="treeRef"
        :key="treeKey"
        node-key="key"
        lazy
        :load="loadNode"
        :props="{ label: 'name', isLeaf: 'isLeaf' }"
        :expand-on-click-node="false"
        highlight-current
        :current-node-key="currentKey"
        empty-text="暂无目录或文档"
        @node-click="handleNodeClick"
      >
        <template #default="{ data }">
          <span class="flex min-w-0 flex-1 items-center gap-1.5">
            <ElIcon :size="14" class="shrink-0">
              <Folder v-if="data.type === 'folder'" />
              <Document v-else />
            </ElIcon>
            <span class="truncate" :title="data.name">{{ data.name }}</span>
            <span
              v-if="data.type === 'document'"
              class="ml-auto shrink-0 text-[11px] text-gray-400"
            >
              V{{ data.document?.currentVersionNo ?? 0 }}
            </span>
          </span>
        </template>
      </ElTree>
    </div>

    <div class="mt-2 text-xs text-gray-400">
      点击目录加载右侧文档；点击文档直接在右侧打开详情。
    </div>
  </ElCard>
</template>

<script setup lang="ts">
  import { computed, ref } from 'vue'
  import type { TreeInstance } from 'element-plus'
  import { Document, Folder } from '@element-plus/icons-vue'
  import { fetchGetDocTree } from '@/api/docs'
  import type { DocFolder, DocTreeNodeDocument } from '@harness/contracts'

  defineOptions({ name: 'DocsTree' })

  interface Props {
    spaceId: string
    selectedFolderId?: string | null
    /** 父级递增此值以刷新根层（新建目录/文档后） */
    refreshKey?: number
  }

  interface TreeNode {
    key: string
    id: string
    name: string
    type: 'folder' | 'document'
    isLeaf?: boolean
    folder?: DocFolder
    document?: DocTreeNodeDocument
  }

  const props = withDefaults(defineProps<Props>(), {
    selectedFolderId: null,
    refreshKey: 0
  })

  const emit = defineEmits<{
    (e: 'select-folder', folder: DocFolder | null): void
    (e: 'open-document', id: string): void
    (e: 'create-folder', parentId: string | null): void
    (e: 'create-document', folderId: string | null): void
  }>()

  const treeRef = ref<TreeInstance>()
  const loading = ref(false)
  const rootKey = ref(0)

  const treeKey = computed(() => `${props.spaceId}-${rootKey.value}-${props.refreshKey}`)
  const currentKey = computed(() =>
    props.selectedFolderId ? `folder:${props.selectedFolderId}` : ''
  )

  function buildNodes(folders: DocFolder[], documents: DocTreeNodeDocument[]): TreeNode[] {
    const folderNodes: TreeNode[] = folders.map((folder) => ({
      key: `folder:${folder.id}`,
      id: folder.id,
      name: folder.name,
      type: 'folder',
      isLeaf: false,
      folder
    }))
    const documentNodes: TreeNode[] = documents.map((doc) => ({
      key: `document:${doc.id}`,
      id: doc.id,
      name: doc.name,
      type: 'document',
      isLeaf: true,
      document: doc
    }))
    return [...folderNodes, ...documentNodes]
  }

  async function loadNode(rawNode: unknown, resolve: (data: TreeNode[]) => void): Promise<void> {
    if (!props.spaceId) {
      resolve([])
      return
    }
    const node = rawNode as { level: number; data?: TreeNode }
    if (node.level === 0) {
      loading.value = true
      try {
        const result = await fetchGetDocTree(props.spaceId)
        resolve(buildNodes(result.folders, result.documents))
      } catch {
        resolve([])
      } finally {
        loading.value = false
      }
      return
    }
    const data = node.data
    if (data?.type !== 'folder') {
      resolve([])
      return
    }
    try {
      const result = await fetchGetDocTree(props.spaceId, data.id)
      resolve(buildNodes(result.folders, result.documents))
    } catch {
      resolve([])
    }
  }

  function handleNodeClick(data: TreeNode): void {
    if (data.type === 'folder') {
      emit('select-folder', data.folder ?? null)
    } else {
      emit('open-document', data.id)
    }
  }

  function resetRoot(): void {
    treeRef.value?.setCurrentKey('')
    emit('select-folder', null)
  }

  function refresh(): void {
    // key 变化会重建 ElTree，由 lazy load 重新拉取根层，避免 data 与 load 双写
    rootKey.value += 1
  }

  function setCurrentFolder(folderId: string | null): void {
    treeRef.value?.setCurrentKey(folderId ? `folder:${folderId}` : '')
  }

  defineExpose({ refresh, setCurrentFolder })
</script>

<style scoped>
  .docs-tree-card {
    display: flex;
    flex-direction: column;
  }

  .docs-tree-panel {
    min-height: 240px;
    max-height: calc(100vh - 250px);
    overflow: auto;
  }

  :deep(.el-tree-node__content) {
    height: 32px;
  }
</style>
