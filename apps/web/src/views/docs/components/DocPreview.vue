<!-- 非 HTML 文档预览：xlsx 分 sheet 表格、pptx 分页卡片、blocks 通用块列表 -->
<template>
  <div class="doc-preview">
    <ElAlert v-if="result?.degraded" class="mb-3" type="warning" :closable="false" show-icon>
      <template #title>当前为降级预览</template>
      <div class="mt-1 text-xs">文件较大或解析超时，预览内容可能不完整。</div>
      <ElButton class="mt-2" size="small" :disabled="!canDownload" @click="emit('download')">
        下载完整文件
      </ElButton>
    </ElAlert>

    <ElAlert v-if="error" class="mb-3" type="error" :closable="false" show-icon :title="error">
      <div class="mt-2">
        <ElButton size="small" :disabled="!canDownload" @click="emit('download')"
          >下载查看</ElButton
        >
      </div>
    </ElAlert>

    <template v-else-if="result">
      <!-- xlsx：每个 sheet 一张表 -->
      <template v-if="result.kind === 'xlsx'">
        <ElEmpty v-if="!sheetViews.length" description="该表格没有可预览的内容" />
        <ElCard
          v-for="sheet in sheetViews"
          :key="sheet.name"
          class="docs-sheet-card"
          shadow="never"
        >
          <template #header>
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm font-medium">{{ sheet.name || '未命名工作表' }}</span>
              <ElTag size="small" effect="plain">{{ sheet.totalRows }} 行</ElTag>
              <ElTag v-if="sheet.truncatedColumns" size="small" type="warning" effect="plain">
                仅显示前 {{ COL_LIMIT }} 列
              </ElTag>
              <span v-if="sheet.truncatedRows" class="ml-auto text-xs text-gray-400">
                仅显示前 {{ ROW_LIMIT }} 行，完整内容请下载查看
              </span>
            </div>
          </template>

          <div v-if="sheet.header.length" class="docs-sheet-scroll">
            <table class="docs-sheet-table">
              <thead>
                <tr>
                  <th v-for="(cell, colIndex) in sheet.header" :key="`h-${colIndex}`">
                    {{ cell || ' ' }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, rowIndex) in sheet.body" :key="`r-${rowIndex}`">
                  <td v-for="(cell, colIndex) in row" :key="`c-${colIndex}`">
                    {{ cell || ' ' }}
                  </td>
                </tr>
              </tbody>
            </table>
            <div v-if="!sheet.body.length" class="py-6 text-center text-xs text-gray-400">
              该 sheet 只有表头
            </div>
          </div>
          <div v-else class="py-4 text-center text-xs text-gray-400">该 sheet 没有数据</div>
        </ElCard>
        <div v-if="result.sheets && result.sheets.length > 1" class="text-xs text-gray-400">
          共 {{ result.sheets.length }} 张 sheet
        </div>
      </template>

      <!-- pptx：每页一张卡片 -->
      <template v-else-if="result.kind === 'pptx'">
        <ElEmpty v-if="!slideViews.length" description="该演示文稿没有可预览的文本" />
        <ElCard
          v-for="slide in slideViews"
          :key="slide.index"
          class="docs-slide-card"
          shadow="never"
        >
          <template #header>
            <div class="flex flex-wrap items-center gap-2">
              <ElTag size="small" type="primary" effect="plain">Slide {{ slide.index }}</ElTag>
              <span class="text-xs text-gray-400">{{ slide.paragraphs.length }} 段文本</span>
            </div>
          </template>
          <div v-if="slide.paragraphs.length" class="space-y-2">
            <p
              v-for="(paragraph, paraIndex) in slide.paragraphs"
              :key="paraIndex"
              class="docs-slide-paragraph"
            >
              {{ paragraph }}
            </p>
          </div>
          <div v-else class="text-xs text-gray-400">本页没有可提取的文本</div>
        </ElCard>
      </template>

      <!-- blocks：docx / pdf / md / txt 通用 -->
      <template v-else>
        <ElEmpty v-if="!result.blocks?.length" description="该文档没有可预览的文本内容" />
        <div v-else class="docs-block-list">
          <div
            v-for="(block, index) in result.blocks"
            :key="index"
            class="docs-block-item"
            :class="blockClass(block)"
          >
            <div v-if="blockLocation(block)" class="mb-1">
              <ElTag size="small" type="info" effect="plain">{{ blockLocation(block) }}</ElTag>
            </div>
            <h3 v-if="isHeading(block)" class="docs-block-heading" :class="headingClass(block)">
              {{ block.text }}
            </h3>
            <div v-else-if="isList(block)" class="docs-block-li">{{ block.text }}</div>
            <pre v-else-if="isTable(block)" class="docs-block-pre">{{ block.text }}</pre>
            <p v-else class="docs-block-p">{{ block.text }}</p>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import type { DocPreviewBlock, DocPreviewResult, DocPreviewSheet } from '@harness/contracts'

  defineOptions({ name: 'DocsDocPreview' })

  interface Props {
    result?: DocPreviewResult | null
    error?: string
    canDownload?: boolean
  }

  const props = withDefaults(defineProps<Props>(), {
    result: null,
    error: '',
    canDownload: false
  })

  const emit = defineEmits<{
    (e: 'download'): void
  }>()

  /** 单个 sheet 最多展示的数据行（不含表头）与列 */
  const ROW_LIMIT = 200
  const COL_LIMIT = 50

  interface SheetView {
    name: string
    header: string[]
    body: string[][]
    totalRows: number
    truncatedRows: boolean
    truncatedColumns: boolean
  }

  interface SlideView {
    index: number
    paragraphs: string[]
  }

  const sheetViews = computed<SheetView[]>(() =>
    (props.result?.sheets ?? []).map((sheet: DocPreviewSheet) => {
      const rows = sheet.rows ?? []
      const totalColumns = rows.reduce((max, row) => Math.max(max, row.length), 0)
      const columnCount = Math.min(totalColumns, COL_LIMIT)
      const dataRows = rows.slice(1, ROW_LIMIT + 1)
      const pad = (row: string[]): string[] =>
        Array.from({ length: columnCount }, (_, index) => row[index] ?? '')
      return {
        name: sheet.name,
        header: pad(rows[0] ?? []),
        body: dataRows.map(pad),
        totalRows: Math.max(rows.length - 1, 0),
        truncatedRows: rows.length - 1 > ROW_LIMIT,
        truncatedColumns: totalColumns > COL_LIMIT
      }
    })
  )

  const slideViews = computed<SlideView[]>(() =>
    (props.result?.slides ?? []).map((slide, index) => ({
      index: slide.index || index + 1,
      paragraphs: (slide.paragraphs ?? []).filter((paragraph) => paragraph.trim().length > 0)
    }))
  )

  function isHeading(block: DocPreviewBlock): boolean {
    return block.type === 'heading' || block.type === 'title'
  }

  function isList(block: DocPreviewBlock): boolean {
    return block.type === 'list' || block.type.startsWith('list-') || block.type === 'bullet'
  }

  function isTable(block: DocPreviewBlock): boolean {
    return block.type === 'table' || block.type.startsWith('table-')
  }

  function headingClass(block: DocPreviewBlock): Record<string, boolean> {
    return {
      'is-level-1': (block.level ?? 1) <= 1,
      'is-level-2': (block.level ?? 1) === 2,
      'is-level-3': (block.level ?? 1) >= 3
    }
  }

  function blockClass(block: DocPreviewBlock): Record<string, boolean> {
    return {
      'is-heading': isHeading(block),
      'is-list': isList(block),
      'is-table': isTable(block)
    }
  }

  function blockLocation(block: DocPreviewBlock): string {
    if (block.sheet) return `Sheet ${block.sheet}`
    if (block.slide) return `Slide ${block.slide}`
    return ''
  }
</script>

<style scoped>
  .docs-sheet-card + .docs-sheet-card,
  .docs-slide-card + .docs-slide-card {
    margin-top: 12px;
  }

  .docs-sheet-scroll {
    max-height: 480px;
    overflow: auto;
  }

  .docs-sheet-table {
    width: max-content;
    min-width: 100%;
    border-collapse: collapse;
    font-size: 13px;
    line-height: 1.6;
  }

  .docs-sheet-table th,
  .docs-sheet-table td {
    max-width: 320px;
    min-width: 80px;
    padding: 6px 10px;
    border: 1px solid var(--el-border-color-lighter);
    text-align: left;
    vertical-align: top;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .docs-sheet-table th {
    position: sticky;
    top: 0;
    z-index: 1;
    font-weight: 600;
    background: var(--el-fill-color-light);
  }

  .docs-slide-paragraph {
    margin: 0;
    font-size: 14px;
    line-height: 1.75;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .docs-block-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .docs-block-heading {
    margin: 0;
    font-weight: 600;
    line-height: 1.5;
  }

  .docs-block-heading.is-level-1 {
    font-size: 18px;
  }

  .docs-block-heading.is-level-2 {
    font-size: 16px;
  }

  .docs-block-heading.is-level-3 {
    font-size: 14px;
  }

  .docs-block-p {
    margin: 0;
    font-size: 14px;
    line-height: 1.75;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .docs-block-li {
    position: relative;
    padding-left: 16px;
    font-size: 14px;
    line-height: 1.75;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .docs-block-li::before {
    position: absolute;
    left: 2px;
    content: '•';
    color: var(--el-text-color-secondary);
  }

  .docs-block-pre {
    margin: 0;
    padding: 8px 10px;
    overflow: auto;
    font-family: ui-monospace, SFMono-Regular, Consolas, 'Liberation Mono', monospace;
    font-size: 12px;
    line-height: 1.6;
    white-space: pre-wrap;
    word-break: break-word;
    background: var(--el-fill-color-light);
    border-radius: 4px;
  }
</style>
