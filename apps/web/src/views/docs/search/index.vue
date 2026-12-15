<!-- 全文检索：标题 + 正文 + 历史版本，结果带版本位置 -->
<template>
  <div class="docs-search-page">
    <ElCard shadow="never" class="mb-4">
      <div class="flex flex-wrap items-center gap-3">
        <ElButton link type="primary" @click="backToSpaces">← 文档空间</ElButton>
        <ElDivider direction="vertical" />
        <div>
          <h2 class="text-lg font-medium">全文检索</h2>
          <p class="mt-0.5 text-xs text-gray-400">
            检索标题与正文，包含历史版本；结果会标注命中版本与当前位置。
          </p>
        </div>
      </div>

      <div class="mt-4 flex flex-wrap items-center gap-3">
        <ElInput
          v-model="q"
          class="max-w-md"
          clearable
          placeholder="输入关键词，回车搜索"
          @keyup.enter="submitSearch"
          @clear="submitSearch"
        />
        <ElSelect v-model="spaceId" clearable placeholder="全部空间" class="w-44">
          <ElOption v-for="space in spaces" :key="space.id" :label="space.name" :value="space.id" />
        </ElSelect>
        <ElSelect v-model="ext" clearable placeholder="全部格式" class="w-32">
          <ElOption v-for="item in extOptions" :key="item" :label="item" :value="item" />
        </ElSelect>
        <label class="flex items-center gap-2 text-sm text-gray-600">
          <ElSwitch v-model="includeHistory" />
          包含历史版本
        </label>
        <ElButton type="primary" :loading="loading" @click="submitSearch">搜索</ElButton>
      </div>
    </ElCard>

    <ElCard v-loading="loading" shadow="never">
      <template #header>
        <div class="flex items-center justify-between">
          <span class="text-sm font-medium">
            搜索结果
            <span v-if="searched" class="ml-1 text-xs font-normal text-gray-400">
              共 {{ total }} 篇文档
            </span>
          </span>
          <ElTag v-if="searched && !includeHistory" size="small" type="info">仅当前版本</ElTag>
        </div>
      </template>

      <div v-if="!searched" class="py-16 text-center text-sm text-gray-400">
        输入关键词后开始检索；历史版本命中会显示落后版数。
      </div>
      <div v-else-if="items.length === 0" class="py-16 text-center text-sm text-gray-400">
        没有找到匹配的文档
      </div>

      <div v-else class="space-y-3">
        <div
          v-for="item in items"
          :key="item.documentId"
          class="cursor-pointer rounded-lg border border-gray-100 p-4 transition hover:border-primary/40 hover:bg-gray-50/60"
          @click="openDocument(item)"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-base font-medium text-gray-800">{{ item.name }}</span>
            <ElTag size="small" type="info">{{ item.ext }}</ElTag>
            <ElTag v-if="item.isCurrent" size="small" type="success"
              >当前 V{{ item.currentVersionNo }}</ElTag
            >
            <ElTag v-else size="small" type="warning">
              命中 V{{ item.hitVersionNo }} · 当前 V{{ item.currentVersionNo }} · 落后
              {{ item.behind }} 版
            </ElTag>
            <span class="text-xs text-gray-400">{{ item.folderPath || '根目录' }}</span>
          </div>

          <p class="mt-2 text-sm leading-6 text-gray-600">
            <template v-for="(part, index) in snippetParts(item.snippet)" :key="index">
              <mark v-if="part.hit" class="rounded bg-yellow-100 px-0.5 text-inherit">{{
                part.text
              }}</mark>
              <span v-else>{{ part.text }}</span>
            </template>
          </p>

          <div v-if="item.hits.length > 1" class="mt-2 flex flex-wrap items-center gap-1.5">
            <span class="text-xs text-gray-400">命中版本：</span>
            <ElTag
              v-for="hit in item.hits"
              :key="hit.versionId"
              size="small"
              :type="hit.isCurrent ? 'success' : 'info'"
              effect="plain"
            >
              V{{ hit.versionNo }}{{ hit.isCurrent ? '（当前）' : `（落后 ${hit.behind} 版）` }}
            </ElTag>
          </div>
        </div>
      </div>

      <div v-if="total > size" class="mt-4 flex justify-end">
        <ElPagination
          v-model:current-page="page"
          :page-size="size"
          :total="total"
          layout="prev, pager, next, total"
          @current-change="runSearch"
        />
      </div>
    </ElCard>
  </div>
</template>

<script setup lang="ts">
  import { onMounted, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { ElMessage } from 'element-plus'
  import { fetchGetDocSpaces, fetchSearchDocDocuments } from '@/api/docs'
  import type { DocSearchItem, DocSpace } from '@harness/contracts'

  defineOptions({ name: 'DocsSearch' })

  const router = useRouter()
  const q = ref('')
  const spaceId = ref('')
  const ext = ref('')
  const includeHistory = ref(true)
  const loading = ref(false)
  const searched = ref(false)
  const items = ref<DocSearchItem[]>([])
  const total = ref(0)
  const page = ref(1)
  const size = 20
  const spaces = ref<DocSpace[]>([])
  const extOptions = ['html', 'docx', 'pdf', 'md', 'txt', 'xlsx', 'pptx']

  function backToSpaces(): void {
    void router.push('/docs/spaces')
  }

  function submitSearch(): void {
    page.value = 1
    void runSearch()
  }

  async function runSearch(): Promise<void> {
    const keyword = q.value.trim()
    if (!keyword) {
      items.value = []
      total.value = 0
      searched.value = false
      return
    }
    loading.value = true
    try {
      const result = await fetchSearchDocDocuments({
        q: keyword,
        spaceId: spaceId.value || undefined,
        ext: ext.value || undefined,
        includeHistory: includeHistory.value,
        page: page.value,
        size
      })
      items.value = result.items
      total.value = result.meta.total
      searched.value = true
    } catch (error) {
      items.value = []
      total.value = 0
      searched.value = true
      ElMessage.error((error as Error)?.message || '检索失败')
    } finally {
      loading.value = false
    }
  }

  function openDocument(item: DocSearchItem): void {
    void router.push({
      path: `/docs/documents/${item.documentId}`,
      query: { spaceId: item.spaceId, versionNo: String(item.hitVersionNo) }
    })
  }

  /** 命中词高亮：不使用 v-html，按关键词切分后逐段渲染。 */
  function snippetParts(text: string): Array<{ text: string; hit: boolean }> {
    const keyword = q.value.trim()
    if (!text) return []
    if (!keyword) return [{ text, hit: false }]
    const lowerText = text.toLowerCase()
    const lowerKeyword = keyword.toLowerCase()
    const parts: Array<{ text: string; hit: boolean }> = []
    let cursor = 0
    let index = lowerText.indexOf(lowerKeyword)
    while (index >= 0) {
      if (index > cursor) parts.push({ text: text.slice(cursor, index), hit: false })
      parts.push({ text: text.slice(index, index + keyword.length), hit: true })
      cursor = index + keyword.length
      index = lowerText.indexOf(lowerKeyword, cursor)
    }
    if (cursor < text.length) parts.push({ text: text.slice(cursor), hit: false })
    return parts
  }

  onMounted(async () => {
    try {
      spaces.value = await fetchGetDocSpaces()
    } catch {
      spaces.value = []
    }
  })
</script>
