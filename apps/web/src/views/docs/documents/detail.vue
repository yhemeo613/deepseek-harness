<!-- 文档详情独立页：从变更流/外部链接直接进入，内部复用 DocViewer -->
<template>
  <div class="p-4">
    <DocViewer
      :document-id="documentId"
      :initial-version-no="initialVersionNo"
      @close="goBack"
      @changed="handleChanged"
    />
  </div>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import DocViewer from '../components/DocViewer.vue'

  defineOptions({ name: 'DocsDocumentDetail' })

  const route = useRoute()
  const router = useRouter()

  const documentId = computed(() => String(route.params.id || ''))
  const initialVersionNo = computed(() => Number(route.query.versionNo) || 0)

  function goBack(): void {
    if (window.history.length > 1) {
      router.back()
    } else {
      router.push('/docs/spaces')
    }
  }

  function handleChanged(): void {
    // 文档变更后由 DocViewer 自行刷新；此处保留扩展点
  }
</script>
