<!-- 系统概览：仅消费 /health* 与 /auth/me/profile，均有后端接口支撑 -->
<template>
  <div class="p-4">
    <ElRow :gutter="16">
      <ElCol :xs="24" :md="12">
        <ElCard shadow="never" class="mb-4">
          <template #header>当前账号</template>
          <ElDescriptions :column="1" border size="small">
            <ElDescriptionsItem label="姓名">{{ profile?.userName || '-' }}</ElDescriptionsItem>
            <ElDescriptionsItem label="邮箱">{{ profile?.email || '-' }}</ElDescriptionsItem>
            <ElDescriptionsItem label="角色">
              <ElTag v-for="role in profile?.roles ?? []" :key="role" class="mr-1" size="small">
                {{ role }}
              </ElTag>
            </ElDescriptionsItem>
            <ElDescriptionsItem label="权限码数量">
              {{ profile?.permissions?.length ?? 0 }}
            </ElDescriptionsItem>
          </ElDescriptions>
        </ElCard>
      </ElCol>

      <ElCol :xs="24" :md="12">
        <ElCard shadow="never" class="mb-4">
          <template #header>
            服务健康
            <ElButton class="float-right" size="small" :loading="loading" @click="loadHealth">
              刷新
            </ElButton>
          </template>
          <ElDescriptions :column="1" border size="small">
            <ElDescriptionsItem label="接口存活">
              <ElTag :type="liveness ? 'success' : 'danger'" size="small">
                {{ liveness ? '正常' : '不可用' }}
              </ElTag>
            </ElDescriptionsItem>
            <ElDescriptionsItem label="PostgreSQL">
              <ElTag :type="dbStatus === 'ok' ? 'success' : 'danger'" size="small">
                {{ dbStatus === 'ok' ? '正常' : '异常' }}
              </ElTag>
            </ElDescriptionsItem>
            <ElDescriptionsItem label="Redis">
              <ElTag :type="redisStatus === 'ok' ? 'success' : 'danger'" size="small">
                {{ redisStatus === 'ok' ? '正常' : '异常' }}
              </ElTag>
            </ElDescriptionsItem>
            <ElDescriptionsItem label="环境">{{ liveness?.env ?? '-' }}</ElDescriptionsItem>
          </ElDescriptions>
        </ElCard>
      </ElCol>
    </ElRow>
  </div>
</template>

<script setup lang="ts">
  import { onMounted, ref } from 'vue'
  import { fetchLiveness, fetchReadiness, type ReadinessResult } from '@/api/health'
  import { fetchGetUserInfo } from '@/api/auth'

  defineOptions({ name: 'Console' })

  const profile = ref<Api.Auth.UserInfo | null>(null)
  const liveness = ref<{ status: string; env: string; uptimeSec: number } | null>(null)
  const dbStatus = ref<string>('')
  const redisStatus = ref<string>('')
  const loading = ref(false)

  async function loadHealth(): Promise<void> {
    loading.value = true
    try {
      liveness.value = await fetchLiveness()
    } catch {
      liveness.value = null
    }
    try {
      const ready: ReadinessResult = await fetchReadiness()
      dbStatus.value = ready.components.database.status
      redisStatus.value = ready.components.redis.status
    } catch {
      dbStatus.value = 'down'
      redisStatus.value = 'down'
    } finally {
      loading.value = false
    }
  }

  onMounted(async () => {
    void loadHealth()
    profile.value = await fetchGetUserInfo().catch(() => null)
  })
</script>