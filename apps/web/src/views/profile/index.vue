<!-- 个人中心：/auth/me/profile + PATCH /users/:id（本人可改姓名/邮箱） -->
<template>
  <div class="p-4">
    <ElRow :gutter="16">
      <ElCol :xs="24" :md="8">
        <ElCard shadow="never" class="mb-4">
          <div class="flex flex-col items-center py-4">
            <ElAvatar :size="72" :src="avatar" />
            <div class="mt-3 text-lg font-medium">{{ profile?.user.name || profile?.user.email }}</div>
            <div class="mt-1 text-xs text-gray-500">{{ profile?.user.email }}</div>
            <div class="mt-3">
              <ElTag v-for="role in profile?.roles ?? []" :key="role" size="small" class="mr-1">
                {{ role }}
              </ElTag>
            </div>
          </div>
          <ElDescriptions :column="1" border size="small">
            <ElDescriptionsItem label="用户 ID">
              <span class="text-xs">{{ profile?.user.id || '-' }}</span>
            </ElDescriptionsItem>
            <ElDescriptionsItem label="账号状态">
              <ElTag :type="profile?.user.isActive ? 'success' : 'info'" size="small">
                {{ profile?.user.isActive ? '启用' : '禁用' }}
              </ElTag>
            </ElDescriptionsItem>
            <ElDescriptionsItem label="创建时间">
              {{ formatTime(profile?.user.createdAt) }}
            </ElDescriptionsItem>
            <ElDescriptionsItem label="权限码数量">
              {{ profile?.permissions?.length ?? 0 }}
            </ElDescriptionsItem>
          </ElDescriptions>
        </ElCard>
      </ElCol>

      <ElCol :xs="24" :md="16">
        <ElCard shadow="never" class="mb-4">
          <template #header>基本资料</template>
          <ElForm :model="form" label-width="90px" class="max-w-lg">
            <ElFormItem label="姓名">
              <ElInput v-model="form.name" placeholder="请输入姓名" />
            </ElFormItem>
            <ElFormItem label="邮箱">
              <ElInput v-model="form.email" placeholder="name@example.com" />
            </ElFormItem>
            <ElFormItem>
              <ElButton type="primary" :loading="saving" @click="save">保存</ElButton>
              <ElButton @click="resetForm">重置</ElButton>
            </ElFormItem>
          </ElForm>
          <p class="text-xs text-gray-500">
            姓名与邮箱由后端 <code>PATCH /users/:id</code> 校验：本人仅可修改这两项，角色与状态需管理员操作。
          </p>
        </ElCard>

        <ElCard shadow="never">
          <template #header>我的权限</template>
          <div v-if="!groupedPermissions.length" class="text-sm text-gray-400">
            当前账号没有分配任何权限码
          </div>
          <div v-for="group in groupedPermissions" :key="group.module" class="mb-3">
            <div class="mb-1 text-sm font-medium text-gray-600">{{ group.module }}</div>
            <ElTag v-for="code in group.codes" :key="code" size="small" class="mr-1 mb-1">
              {{ code }}
            </ElTag>
          </div>
        </ElCard>
      </ElCol>
    </ElRow>
  </div>
</template>

<script setup lang="ts">
  import { computed, onMounted, reactive, ref } from 'vue'
  import { ElMessage } from 'element-plus'
  import { fetchGetMyProfile, fetchUpdateMyProfile } from '@/api/auth'
  import { useUserStore } from '@/store/modules/user'
  import type { UserProfileResult } from '@/types/api/contract'
  import avatarUrl from '@imgs/user/avatar.webp'

  defineOptions({ name: 'Profile' })

  const userStore = useUserStore()

  const profile = ref<UserProfileResult | null>(null)
  const saving = ref(false)
  const avatar = avatarUrl

  const form = reactive({ name: '', email: '' })

  const groupedPermissions = computed(() => {
    const codes = profile.value?.permissions ?? []
    const groups = new Map<string, string[]>()
    for (const code of codes) {
      const [module] = code.split(':')
      const list = groups.get(module) ?? []
      list.push(code)
      groups.set(module, list)
    }
    return [...groups.entries()].map(([module, list]) => ({ module, codes: list.sort() }))
  })

  const formatTime = (value?: string): string => (value ? new Date(value).toLocaleString() : '-')

  function resetForm(): void {
    form.name = profile.value?.user.name ?? ''
    form.email = profile.value?.user.email ?? ''
  }

  async function load(): Promise<void> {
    profile.value = await fetchGetMyProfile()
    resetForm()
  }

  async function save(): Promise<void> {
    if (!profile.value) return
    saving.value = true
    try {
      await fetchUpdateMyProfile(profile.value.user.id, {
        name: form.name || null,
        email: form.email
      })
      ElMessage.success('资料已更新')
      await load()
      userStore.setUserInfo({
        ...(userStore.info as Api.Auth.UserInfo),
        userName: form.name || form.email,
        email: form.email
      })
    } finally {
      saving.value = false
    }
  }

  onMounted(load)
</script>