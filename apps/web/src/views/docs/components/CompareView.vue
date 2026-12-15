<!-- 版本对比：左右并排 / 统一视图，只看变更，新增/删除/修改颜色标记 -->
<template>
  <div class="compare-view">
    <div v-if="loading" v-loading="true" class="compare-loading" />

    <ElAlert v-else-if="error" type="error" :closable="false" show-icon :title="error" />

    <ElEmpty v-else-if="!result" description="选择两个版本后开始对比" />

    <template v-else>
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <span class="text-sm font-medium"
          >V{{ versionLabel(result.from) }} → V{{ versionLabel(result.to) }}</span
        >
        <ElTag type="success" size="small">新增 {{ result.summary?.added ?? 0 }}</ElTag>
        <ElTag type="danger" size="small">删除 {{ result.summary?.removed ?? 0 }}</ElTag>
        <ElTag type="warning" size="small">修改 {{ result.summary?.modified ?? 0 }}</ElTag>
        <ElTag type="info" size="small">未变 {{ result.summary?.unchanged ?? 0 }}</ElTag>
        <ElTag v-if="result.cached" size="small" effect="plain">缓存</ElTag>
        <ElTag v-if="result.degraded" size="small" type="warning" effect="plain">降级对比</ElTag>
        <div class="ml-auto flex flex-wrap items-center gap-3">
          <ElButton
            size="small"
            :loading="exporting === 'docx'"
            :disabled="!canExport"
            @click="exportCompare('docx')"
          >
            导出 Word
          </ElButton>
          <ElButton
            size="small"
            :loading="exporting === 'pdf'"
            :disabled="!canExport"
            @click="exportCompare('pdf')"
          >
            导出 PDF
          </ElButton>
          <ElCheckbox v-model="onlyChanged" size="small">只看变更</ElCheckbox>
          <ElRadioGroup v-model="viewMode" size="small">
            <ElRadioButton value="split">左右</ElRadioButton>
            <ElRadioButton value="unified">统一</ElRadioButton>
          </ElRadioGroup>
        </div>
      </div>

      <div v-if="!visibleChanges.length" class="py-10 text-center text-sm text-gray-400">
        两个版本内容一致
      </div>

      <div v-else-if="viewMode === 'split'" class="compare-split">
        <div class="compare-split-head">
          <span>旧版本</span>
          <span>新版本</span>
        </div>
        <template v-for="(group, groupIndex) in changeGroups" :key="`split-group-${groupIndex}`">
          <div v-if="group.label" class="compare-group-head">{{ group.label }}</div>
          <div
            v-for="(change, index) in group.changes"
            :key="`split-${groupIndex}-${index}`"
            class="compare-split-item"
          >
            <div v-if="changeLocation(change)" class="compare-location">
              <ElTag size="small" type="info" effect="plain">{{ changeLocation(change) }}</ElTag>
            </div>
            <div class="compare-split-row">
              <div class="compare-cell" :class="cellClass(change.type, 'old')">
                <div :class="textClass(change)">
                  {{ oldCellText(change) || ' ' }}
                </div>
                <ElTag v-if="change.type === 'removed'" size="small" type="danger" class="mt-1"
                  >删除</ElTag
                >
                <ElTag
                  v-else-if="change.type === 'modified'"
                  size="small"
                  type="warning"
                  class="mt-1"
                >
                  修改前
                </ElTag>
              </div>
              <div class="compare-cell" :class="cellClass(change.type, 'new')">
                <div :class="textClass(change)">
                  {{ newCellText(change) || ' ' }}
                </div>
                <ElTag v-if="change.type === 'added'" size="small" type="success" class="mt-1"
                  >新增</ElTag
                >
                <ElTag
                  v-else-if="change.type === 'modified'"
                  size="small"
                  type="success"
                  class="mt-1"
                >
                  修改后
                </ElTag>
              </div>
            </div>
          </div>
        </template>
      </div>

      <div v-else class="compare-unified">
        <template v-for="(group, groupIndex) in changeGroups" :key="`unified-group-${groupIndex}`">
          <div v-if="group.label" class="compare-group-head">{{ group.label }}</div>
          <div
            v-for="(change, index) in group.changes"
            :key="`unified-${groupIndex}-${index}`"
            class="compare-block"
            :class="cellClass(change.type, 'new')"
          >
            <div class="mb-1 flex flex-wrap items-center gap-2">
              <ElTag size="small" :type="typeTag(change.type)">{{ typeLabel(change.type) }}</ElTag>
              <span class="text-xs text-gray-400">{{ change.blockType || 'paragraph' }}</span>
              <ElTag v-if="changeLocation(change)" size="small" type="info" effect="plain">
                {{ changeLocation(change) }}
              </ElTag>
            </div>
            <div v-if="change.type === 'removed'" class="text-sm text-red-600 line-through">
              {{ change.oldText ?? change.text }}
            </div>
            <div v-else-if="change.type === 'added'" class="text-sm text-green-700">
              {{ change.newText ?? change.text }}
            </div>
            <div v-else-if="change.type === 'modified'" class="space-y-1">
              <div class="text-sm text-red-600 line-through">
                {{ change.oldText ?? change.text }}
              </div>
              <div class="text-sm text-green-700">{{ change.newText ?? change.text }}</div>
            </div>
            <div v-else :class="textClass(change)">{{ change.text }}</div>
          </div>
        </template>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
  import { computed, ref } from 'vue'
  import { useRoute } from 'vue-router'
  import { ElMessage } from 'element-plus'
  import type {
    DocCompareChange,
    DocCompareChangeType,
    DocCompareResult,
    DocCompareVersionRef
  } from '@harness/contracts'
  import { fetchExportDocCompare, type DocCompareExportFormat } from '@/api/docs-export'
  import { downloadBlob } from '../utils'

  defineOptions({ name: 'DocsCompareView' })

  interface Props {
    result?: DocCompareResult | null
    loading?: boolean
    error?: string
    /** 可选：显式指定文档 ID；缺省从文档详情路由 :id 推断 */
    documentId?: string
  }

  const props = withDefaults(defineProps<Props>(), {
    result: null,
    loading: false,
    error: '',
    documentId: ''
  })

  const route = useRoute()
  const exporting = ref<DocCompareExportFormat | null>(null)

  /** 嵌入空间工作台时路由参数是空间 ID，只有文档详情路由才可安全回退 */
  const exportDocumentId = computed(() => {
    if (props.documentId) return props.documentId
    const param = route.params.id
    if (String(route.name ?? '') === 'DocsDocumentDetail' && typeof param === 'string') {
      return param
    }
    return ''
  })

  function versionId(version: string | DocCompareVersionRef | undefined | null): string {
    if (!version) return ''
    return typeof version === 'string' ? version : version.id
  }

  const canExport = computed(
    () =>
      !!props.result &&
      !!exportDocumentId.value &&
      !!versionId(props.result.from) &&
      !!versionId(props.result.to)
  )

  async function exportCompare(format: DocCompareExportFormat): Promise<void> {
    const result = props.result
    if (!result || !canExport.value || exporting.value) return
    exporting.value = format
    try {
      const blob = await fetchExportDocCompare(exportDocumentId.value, {
        from: versionId(result.from),
        to: versionId(result.to),
        format
      })
      downloadBlob(blob, `对比-V${versionLabel(result.from)}-V${versionLabel(result.to)}.${format}`)
      ElMessage.success(`对比结果已导出为 ${format === 'pdf' ? 'PDF' : 'Word'}`)
    } catch (error) {
      const status = (error as { code?: number }).code
      if (format === 'pdf' && status === 503) {
        ElMessage.error('PDF 中文字体不可用，请联系管理员配置 DOCS_PDF_FONT_PATH')
      } else if (status === 403) {
        ElMessage.error('没有导出对比结果的权限')
      } else {
        ElMessage.error(`导出${format === 'pdf' ? ' PDF' : ' Word'}失败，请稍后重试`)
      }
    } finally {
      exporting.value = null
    }
  }

  const viewMode = ref<'split' | 'unified'>('split')
  const onlyChanged = ref(true)

  function normalizeType(type: string): DocCompareChangeType {
    const value = String(type || '').toLowerCase()
    if (['added', 'add', 'insert', 'inserted'].includes(value)) return 'added'
    if (['removed', 'remove', 'delete', 'deleted'].includes(value)) return 'removed'
    if (['modified', 'modify', 'update', 'updated', 'change', 'changed'].includes(value)) {
      return 'modified'
    }
    return 'unchanged'
  }

  const normalizedChanges = computed<DocCompareChange[]>(() =>
    (props.result?.changes ?? []).map((change) => ({
      ...change,
      type: normalizeType(change.type)
    }))
  )

  const visibleChanges = computed(() =>
    onlyChanged.value
      ? normalizedChanges.value.filter((change) => change.type !== 'unchanged')
      : normalizedChanges.value
  )

  interface ChangeGroup {
    key: string
    label: string
    changes: DocCompareChange[]
  }

  /** 连续相同 sheet/slide 归为一组，便于按表格/幻灯片折叠查看 */
  const changeGroups = computed<ChangeGroup[]>(() => {
    const groups: ChangeGroup[] = []
    for (const change of visibleChanges.value) {
      const key = groupKey(change)
      const label = groupLabel(change)
      const last = groups[groups.length - 1]
      if (last && last.key === key) {
        last.changes.push(change)
      } else {
        groups.push({ key, label, changes: [change] })
      }
    }
    return groups
  })

  function groupKey(change: DocCompareChange): string {
    if (change.sheet) return `sheet:${change.sheet}`
    if (change.slide) return `slide:${change.slide}`
    return ''
  }

  function groupLabel(change: DocCompareChange): string {
    if (change.sheet) return change.sheet
    if (change.slide) return `Slide ${change.slide}`
    return ''
  }

  /** 单条变更位置标记，如「Sheet1 · 行 3」「Slide 2」 */
  function changeLocation(change: DocCompareChange): string {
    const parts: string[] = []
    if (change.sheet) parts.push(change.sheet)
    if (typeof change.row === 'number' && change.row > 0) parts.push(`行 ${change.row}`)
    if (parts.length) return parts.join(' · ')
    if (change.slide) return `Slide ${change.slide}`
    return ''
  }

  function versionLabel(version: string | DocCompareVersionRef): string {
    if (version && typeof version === 'object') {
      if (version.versionNo !== undefined) return String(version.versionNo)
      return version.id ? version.id.slice(0, 8) : '?'
    }
    if (!version) return '?'
    if (/^\d+$/.test(version)) return version
    const match = version.match(/V?(\d+)$/i)
    return match ? match[1] : version.slice(0, 8)
  }

  function typeLabel(type: DocCompareChangeType): string {
    if (type === 'added') return '新增'
    if (type === 'removed') return '删除'
    if (type === 'modified') return '修改'
    return '未变'
  }

  function typeTag(type: DocCompareChangeType): 'success' | 'danger' | 'warning' | 'info' {
    if (type === 'added') return 'success'
    if (type === 'removed') return 'danger'
    if (type === 'modified') return 'warning'
    return 'info'
  }

  function cellClass(type: DocCompareChangeType, side: 'old' | 'new'): Record<string, boolean> {
    return {
      'is-added': type === 'added' && side === 'new',
      'is-removed': type === 'removed' && side === 'old',
      'is-modified-old': type === 'modified' && side === 'old',
      'is-modified-new': type === 'modified' && side === 'new',
      'is-unchanged': type === 'unchanged'
    }
  }

  function textClass(change: DocCompareChange): Record<string, boolean> {
    return {
      'text-sm': true,
      'whitespace-pre-wrap': true,
      'break-words': true,
      'font-semibold': (change.level ?? 0) > 0 || change.blockType === 'heading'
    }
  }

  function oldCellText(change: DocCompareChange): string {
    if (change.type === 'added') return ''
    return change.oldText ?? change.text ?? ''
  }

  function newCellText(change: DocCompareChange): string {
    if (change.type === 'removed') return ''
    return change.newText ?? change.text ?? ''
  }
</script>

<style scoped>
  .compare-loading {
    min-height: 160px;
  }

  .compare-split {
    overflow: hidden;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 6px;
  }

  .compare-split-head {
    display: grid;
    grid-template-columns: 1fr 1fr;
    background: var(--el-fill-color-light);
    border-bottom: 1px solid var(--el-border-color-lighter);
  }

  .compare-split-head span {
    padding: 8px 12px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  .compare-split-head span + span {
    border-left: 1px solid var(--el-border-color-lighter);
  }

  .compare-split-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }

  .compare-split-item {
    border-bottom: 1px solid var(--el-border-color-lighter);
  }

  .compare-split-item:last-child {
    border-bottom: none;
  }

  .compare-group-head {
    padding: 6px 12px;
    font-size: 12px;
    font-weight: 600;
    color: var(--el-text-color-regular);
    background: var(--el-fill-color-lighter);
    border-bottom: 1px solid var(--el-border-color-lighter);
  }

  .compare-unified .compare-group-head {
    border-radius: 4px;
    border-bottom: none;
  }

  .compare-location {
    padding: 6px 12px 0;
  }

  .compare-cell {
    padding: 8px 12px;
    min-height: 40px;
  }

  .compare-cell + .compare-cell {
    border-left: 1px solid var(--el-border-color-lighter);
  }

  .is-added {
    background: #f0f9eb;
  }

  .is-removed {
    background: #fef0f0;
  }

  .is-modified-old {
    background: #fdf6ec;
  }

  .is-modified-new {
    background: #f0f9eb;
  }

  .is-unchanged {
    background: transparent;
  }

  .compare-unified {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .compare-block {
    padding: 8px 12px;
    border-radius: 4px;
    border-left: 3px solid var(--el-border-color);
  }

  .compare-block.is-added {
    border-left-color: var(--el-color-success);
  }

  .compare-block.is-removed {
    border-left-color: var(--el-color-danger);
  }

  .compare-block.is-modified-new {
    border-left-color: var(--el-color-warning);
  }

  .compare-unified .is-removed {
    background: #fef0f0;
  }

  .compare-unified .is-added {
    background: #f0f9eb;
  }

  .compare-unified .is-modified-old {
    background: #fdf6ec;
  }

  .compare-unified .is-modified-new {
    background: transparent;
  }
</style>
