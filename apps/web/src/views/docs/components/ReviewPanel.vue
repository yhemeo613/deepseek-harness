<!-- 文档评审：提交当前版本、评审时间线与通过/驳回 -->
<template>
  <div v-loading="loading" class="docs-reviews">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <span class="text-sm font-medium"
        >评审记录 {{ reviews.length ? `(${reviews.length})` : '' }}</span
      >
      <ElButton
        v-auth="'docs:review:submit'"
        type="primary"
        :disabled="!currentVersion"
        @click="openSubmit"
      >
        提交评审
      </ElButton>
    </div>

    <ElAlert
      v-if="!currentVersion"
      class="mb-3"
      type="info"
      :closable="false"
      show-icon
      title="文档还没有可评审的版本"
    />

    <ElEmpty
      v-if="!loading && reviews.length === 0"
      description="还没有评审记录"
      :image-size="80"
    />

    <div v-else class="space-y-3">
      <div v-for="review in reviews" :key="review.id" class="rounded-lg border border-gray-100 p-3">
        <div class="flex flex-wrap items-center gap-2">
          <ElTag size="small" :type="statusTagType(review.status)">
            {{ statusLabel(review.status) }}
          </ElTag>
          <span class="text-sm font-medium">V{{ review.versionNo }}</span>
          <span class="text-xs text-gray-400">
            提交：{{ review.submitterName }} · {{ formatDateTime(review.createdAt) }}
          </span>
          <span v-if="review.reviewerName" class="text-xs text-gray-400">
            评审：{{ review.reviewerName }}
            <template v-if="review.reviewedAt"> · {{ formatDateTime(review.reviewedAt) }}</template>
          </span>
          <span v-if="review.status === 'SUBMITTED'" class="ml-auto flex items-center gap-1">
            <ElButton
              v-auth="'docs:review:approve'"
              type="success"
              link
              size="small"
              @click="approve(review)"
            >
              通过
            </ElButton>
            <ElButton
              v-auth="'docs:review:approve'"
              type="danger"
              link
              size="small"
              @click="reject(review)"
            >
              驳回
            </ElButton>
          </span>
        </div>
        <p v-if="review.comment" class="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-700">
          {{ review.comment }}
        </p>
      </div>
    </div>

    <ElDialog v-model="submitVisible" title="提交评审" width="520px">
      <div class="space-y-3">
        <div class="flex flex-wrap items-center gap-2 text-sm text-gray-600">
          <span>评审版本</span>
          <ElTag v-if="currentVersion" type="primary" effect="plain">
            V{{ currentVersion.versionNo }}
          </ElTag>
          <span v-if="currentVersion?.message" class="truncate text-xs text-gray-400">
            版本说明：{{ currentVersion.message }}
          </span>
        </div>
        <ElInput
          v-model="submitComment"
          type="textarea"
          :rows="3"
          maxlength="1000"
          show-word-limit
          placeholder="评审说明（可选）：本次改动点、需要重点关注的内容"
        />
      </div>
      <template #footer>
        <ElButton @click="submitVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="submitting" @click="submit">提交</ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<script setup lang="ts">
  import { onMounted, ref, watch } from 'vue'
  import { ElMessage, ElMessageBox } from 'element-plus'
  import {
    fetchApproveDocReview,
    fetchGetDocReviews,
    fetchRejectDocReview,
    fetchSubmitDocReview
  } from '@/api/docs-reviews'
  import type { DocReview, DocReviewStatus, DocVersion } from '@harness/contracts'
  import { formatDateTime } from '../utils'

  defineOptions({ name: 'DocsReviewPanel' })

  const props = defineProps<{
    documentId: string
    currentVersion?: DocVersion | null
  }>()
  const emit = defineEmits<{ (e: 'changed'): void }>()

  const reviews = ref<DocReview[]>([])
  const loading = ref(false)
  const submitting = ref(false)
  const submitVisible = ref(false)
  const submitComment = ref('')

  const STATUS_LABELS: Record<DocReviewStatus, string> = {
    SUBMITTED: '待评审',
    APPROVED: '通过',
    REJECTED: '驳回'
  }

  const STATUS_TYPES: Record<DocReviewStatus, 'warning' | 'success' | 'danger'> = {
    SUBMITTED: 'warning',
    APPROVED: 'success',
    REJECTED: 'danger'
  }

  function statusLabel(status: DocReviewStatus): string {
    return STATUS_LABELS[status]
  }

  function statusTagType(status: DocReviewStatus): 'warning' | 'success' | 'danger' {
    return STATUS_TYPES[status]
  }

  async function loadReviews(): Promise<void> {
    loading.value = true
    try {
      reviews.value = await fetchGetDocReviews(props.documentId)
    } catch {
      reviews.value = []
    } finally {
      loading.value = false
    }
  }

  function openSubmit(): void {
    if (!props.currentVersion) {
      ElMessage.warning('文档还没有可评审的版本')
      return
    }
    submitComment.value = ''
    submitVisible.value = true
  }

  async function submit(): Promise<void> {
    if (!props.currentVersion) return
    submitting.value = true
    try {
      const comment = submitComment.value.trim()
      await fetchSubmitDocReview(props.documentId, {
        versionId: props.currentVersion.id,
        comment: comment || undefined
      })
      submitVisible.value = false
      ElMessage.success(`已提交 V${props.currentVersion.versionNo} 评审`)
      await loadReviews()
      emit('changed')
    } catch {
      // 拦截器已提示
    } finally {
      submitting.value = false
    }
  }

  async function approve(review: DocReview): Promise<void> {
    let comment: string | undefined
    try {
      const result = await ElMessageBox.prompt('通过意见（可选）', '评审通过', {
        inputType: 'textarea',
        inputPlaceholder: '补充通过意见',
        confirmButtonText: '通过',
        cancelButtonText: '取消',
        type: 'success'
      })
      comment = typeof result.value === 'string' ? result.value.trim() || undefined : undefined
    } catch {
      return
    }
    try {
      await fetchApproveDocReview(review.id, { comment })
      ElMessage.success(`V${review.versionNo} 评审已通过`)
      await loadReviews()
      emit('changed')
    } catch {
      // 拦截器已提示
    }
  }

  async function reject(review: DocReview): Promise<void> {
    let comment = ''
    try {
      const result = await ElMessageBox.prompt('驳回意见（必填）', '评审驳回', {
        inputType: 'textarea',
        inputPlaceholder: '请说明需要修改的内容',
        confirmButtonText: '驳回',
        cancelButtonText: '取消',
        type: 'warning',
        inputValidator: (value: string) => (value?.trim() ? true : '请填写驳回意见')
      })
      comment = typeof result.value === 'string' ? result.value.trim() : ''
    } catch {
      return
    }
    if (!comment) return
    try {
      await fetchRejectDocReview(review.id, { comment })
      ElMessage.success(`V${review.versionNo} 评审已驳回`)
      await loadReviews()
      emit('changed')
    } catch {
      // 拦截器已提示
    }
  }

  watch(
    () => props.documentId,
    () => {
      submitVisible.value = false
      void loadReviews()
    }
  )

  onMounted(() => {
    void loadReviews()
  })
</script>
