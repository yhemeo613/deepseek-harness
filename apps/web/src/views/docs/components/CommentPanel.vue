<!-- 文档评论：一级评论 + 回复；订阅文档更新开关 -->
<template>
  <div class="docs-comments" v-loading="loading">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <span class="text-sm font-medium">评论 {{ total ? `(${total})` : '' }}</span>
      <label
        v-auth="'docs:subscription:manage'"
        class="flex items-center gap-2 text-xs text-gray-500"
      >
        <ElSwitch
          v-model="subscribed"
          size="small"
          :loading="subscriptionLoading"
          @change="toggleSubscription"
        />
        订阅文档更新
      </label>
    </div>

    <div class="mb-4 flex items-start gap-2">
      <ElInput
        v-model="draft"
        type="textarea"
        :rows="3"
        maxlength="5000"
        show-word-limit
        placeholder="写下评论，支持 @ 提及与段落讨论（不进入版本）"
      />
      <ElButton v-auth="'docs:comment:create'" type="primary" :loading="submitting" @click="submit">
        发表
      </ElButton>
    </div>

    <ElEmpty v-if="!loading && comments.length === 0" description="还没有评论" :image-size="80" />

    <div v-else class="space-y-4">
      <div
        v-for="comment in comments"
        :key="comment.id"
        class="rounded-lg border border-gray-100 p-3"
      >
        <div class="flex flex-wrap items-center gap-2 text-xs text-gray-400">
          <span class="font-medium text-gray-700">{{ comment.authorName }}</span>
          <span>{{ formatDateTime(comment.createdAt) }}</span>
          <ElTag v-if="comment.versionNo" size="small" effect="plain"
            >评论于 V{{ comment.versionNo }}</ElTag
          >
          <ElTag v-if="comment.resolved" size="small" type="success">已解决</ElTag>
          <span class="ml-auto flex items-center gap-1">
            <ElButton v-auth="'docs:comment:create'" link size="small" @click="startReply(comment)">
              回复
            </ElButton>
            <ElButton
              v-auth="'docs:comment:create'"
              link
              size="small"
              @click="toggleResolved(comment)"
            >
              {{ comment.resolved ? '重新打开' : '标记解决' }}
            </ElButton>
            <ElButton
              v-auth="'docs:comment:delete'"
              link
              type="danger"
              size="small"
              @click="remove(comment)"
            >
              删除
            </ElButton>
          </span>
        </div>
        <p class="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-700">{{
          comment.content
        }}</p>

        <div v-if="comment.replies?.length" class="mt-3 space-y-2 border-l-2 border-gray-100 pl-3">
          <div v-for="reply in comment.replies" :key="reply.id" class="rounded bg-gray-50/70 p-2">
            <div class="flex flex-wrap items-center gap-2 text-xs text-gray-400">
              <span class="font-medium text-gray-700">{{ reply.authorName }}</span>
              <span>{{ formatDateTime(reply.createdAt) }}</span>
              <ElButton
                v-auth="'docs:comment:delete'"
                link
                type="danger"
                size="small"
                class="ml-auto"
                @click="remove(reply)"
              >
                删除
              </ElButton>
            </div>
            <p class="mt-1 whitespace-pre-wrap text-sm text-gray-600">{{ reply.content }}</p>
          </div>
        </div>

        <div v-if="replyToId === comment.id" class="mt-3 flex items-start gap-2">
          <ElInput
            v-model="replyDraft"
            type="textarea"
            :rows="2"
            maxlength="5000"
            placeholder="回复这条评论"
          />
          <div class="flex flex-col gap-1">
            <ElButton
              type="primary"
              size="small"
              :loading="submitting"
              @click="submitReply(comment)"
            >
              回复
            </ElButton>
            <ElButton size="small" @click="cancelReply">取消</ElButton>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { onMounted, ref } from 'vue'
  import { ElMessage, ElMessageBox } from 'element-plus'
  import {
    fetchCreateDocComment,
    fetchDeleteDocComment,
    fetchGetDocComments,
    fetchGetDocSubscription,
    fetchSubscribeDocTarget,
    fetchUnsubscribeDocTarget,
    fetchUpdateDocComment
  } from '@/api/docs'
  import type { DocComment } from '@harness/contracts'
  import { formatDateTime } from '../utils'

  defineOptions({ name: 'DocsCommentPanel' })

  const props = defineProps<{ documentId: string }>()
  const emit = defineEmits<{ (e: 'changed'): void }>()

  const comments = ref<DocComment[]>([])
  const total = ref(0)
  const loading = ref(false)
  const submitting = ref(false)
  const draft = ref('')
  const replyToId = ref('')
  const replyDraft = ref('')
  const subscribed = ref(false)
  const subscriptionLoading = ref(false)

  async function loadComments(): Promise<void> {
    loading.value = true
    try {
      const result = await fetchGetDocComments(props.documentId)
      comments.value = result.items
      total.value = result.meta.total
    } catch {
      comments.value = []
      total.value = 0
    } finally {
      loading.value = false
    }
  }

  async function loadSubscription(): Promise<void> {
    try {
      subscribed.value = (await fetchGetDocSubscription('DOCUMENT', props.documentId)).subscribed
    } catch {
      subscribed.value = false
    }
  }

  async function toggleSubscription(value: string | number | boolean): Promise<void> {
    subscriptionLoading.value = true
    try {
      if (value) {
        await fetchSubscribeDocTarget('DOCUMENT', props.documentId)
        ElMessage.success('已订阅文档更新')
      } else {
        await fetchUnsubscribeDocTarget('DOCUMENT', props.documentId)
        ElMessage.success('已取消订阅')
      }
    } catch {
      subscribed.value = !value
    } finally {
      subscriptionLoading.value = false
    }
  }

  async function submit(): Promise<void> {
    if (!draft.value.trim()) {
      ElMessage.warning('评论内容不能为空')
      return
    }
    submitting.value = true
    try {
      await fetchCreateDocComment(props.documentId, { content: draft.value.trim() })
      draft.value = ''
      await loadComments()
      emit('changed')
    } catch {
      // 拦截器已提示
    } finally {
      submitting.value = false
    }
  }

  function startReply(comment: DocComment): void {
    replyToId.value = comment.id
    replyDraft.value = ''
  }

  function cancelReply(): void {
    replyToId.value = ''
    replyDraft.value = ''
  }

  async function submitReply(comment: DocComment): Promise<void> {
    if (!replyDraft.value.trim()) {
      ElMessage.warning('回复内容不能为空')
      return
    }
    submitting.value = true
    try {
      await fetchCreateDocComment(props.documentId, {
        content: replyDraft.value.trim(),
        parentId: comment.id,
        versionNo: comment.versionNo ?? undefined
      })
      cancelReply()
      await loadComments()
      emit('changed')
    } catch {
      // 拦截器已提示
    } finally {
      submitting.value = false
    }
  }

  async function toggleResolved(comment: DocComment): Promise<void> {
    try {
      await fetchUpdateDocComment(comment.id, { resolved: !comment.resolved })
      await loadComments()
    } catch {
      // 拦截器已提示
    }
  }

  async function remove(comment: DocComment): Promise<void> {
    try {
      await ElMessageBox.confirm('删除后不可恢复，确定删除这条评论？', '删除评论', {
        type: 'warning'
      })
      await fetchDeleteDocComment(comment.id)
      await loadComments()
    } catch {
      // 取消或拦截器提示
    }
  }

  onMounted(async () => {
    await Promise.all([loadComments(), loadSubscription()])
  })
</script>
