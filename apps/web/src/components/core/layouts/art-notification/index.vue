<!-- 通知中心：数据来自审计日志（/system/logs），无 mock -->
<template>
  <div
    v-show="visible"
    class="art-notification-panel art-card-sm !shadow-xl"
    :style="{
      transform: show ? 'scaleY(1)' : 'scaleY(0.9)',
      opacity: show ? 1 : 0
    }"
    @click.stop
  >
    <div class="flex-cb px-3.5 mt-3.5">
      <span class="text-base font-medium text-g-800">
        通知中心
        <span v-if="store.failureCount" class="ml-1 text-xs text-danger">
          （{{ store.failureCount }} 条失败）
        </span>
      </span>
      <span
        class="text-xs text-g-800 px-1.5 py-1 c-p select-none rounded hover:bg-g-200"
        @click="store.markAllRead()"
      >
        全部已读
      </span>
    </div>

    <div class="h-[320px] overflow-y-auto scrollbar-thin mt-2">
      <div v-if="store.loading" class="py-10 text-center text-sm text-g-500">加载中…</div>

      <div v-else-if="store.forbidden" class="px-4 py-10 text-center text-sm text-g-500">
        无通知查看权限（需要 <code>system:log:read</code>）
      </div>

      <div v-else-if="store.items.length === 0" class="px-4 py-10 text-center text-sm text-g-500">
        暂无通知
      </div>

      <ul v-else>
        <li
          v-for="item in store.items"
          :key="item.id"
          class="box-border flex-c px-3.5 py-3 c-p border-b border-[var(--art-card-border)] last:border-b-0 hover:bg-g-200/60"
          @click="goLogs"
        >
          <div
            class="size-9 leading-9 text-center rounded-lg flex-cc"
            :class="item.success ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'"
          >
            <ArtSvgIcon
              class="text-lg !bg-transparent"
              :icon="item.success ? 'ri:check-line' : 'ri:error-warning-line'"
            />
          </div>
          <div class="w-[calc(100%-45px)] ml-3.5">
            <h4 class="text-sm font-normal leading-5.5 text-g-900">
              {{ item.module }} · {{ item.action }}
              <ElTag v-if="!item.success" type="danger" size="small" class="ml-1">失败</ElTag>
            </h4>
            <p class="mt-1 text-xs text-g-500">
              {{ item.actorName || item.actorId || '匿名' }} · {{ formatTime(item.createdAt) }}
            </p>
          </div>
        </li>
      </ul>
    </div>

    <div class="border-t border-[var(--art-card-border)] px-3.5 py-2.5 text-center">
      <span class="text-xs text-g-600 c-p hover:text-primary" @click="goLogs">
        查看全部日志 →
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { computed } from 'vue'
  import { useRouter } from 'vue-router'
  import { useNotificationStore } from '@/store/modules/notification'

  defineOptions({ name: 'ArtNotification' })

  const props = defineProps<{ value: boolean }>()

  const visible = computed(() => props.value)
  const show = computed(() => props.value)

  const store = useNotificationStore()
  const router = useRouter()

  const formatTime = (value: string): string => (value ? new Date(value).toLocaleString() : '')

  function goLogs(): void {
    void router.push('/system/log')
  }
</script>

<style scoped lang="scss">
  .art-notification-panel {
    position: absolute;
    top: 58px;
    right: 120px;
    z-index: 100;
    width: 360px;
    transition:
      transform 0.2s ease,
      opacity 0.2s ease;
  }
</style>