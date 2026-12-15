<!-- 文档空间列表：卡片展示空间与角色，新建空间入口 -->
<template>
  <div class="p-4">
    <div class="mb-4 flex flex-wrap items-end gap-3">
      <div>
        <h2 class="text-lg font-semibold">文档空间</h2>
        <p class="mt-1 text-sm text-gray-500">
          按空间组织目录与文档；进入空间后可查看目录树、版本与变更记录。
        </p>
      </div>
      <div class="ml-auto flex items-center gap-2">
        <ElBadge :value="unreadCount" :hidden="!unreadCount">
          <ElButton v-auth="'docs:notification:read'" @click="router.push('/docs/notifications')">
            通知
          </ElButton>
        </ElBadge>
        <ElButton v-auth="'docs:search:use'" @click="router.push('/docs/search')">
          全文检索
        </ElButton>
        <ElButton v-auth="'docs:admin:read'" @click="router.push('/docs/admin')">
          文档管理
        </ElButton>
        <ElButton :loading="loading" @click="reload">刷新</ElButton>
        <ElButton v-auth="'docs:space:create'" type="primary" @click="openCreate">
          新建空间
        </ElButton>
      </div>
    </div>

    <ElCard v-if="forbidden" shadow="never">
      <ElResult
        status="403"
        title="无权访问文档空间"
        sub-title="请联系管理员开通 docs:space:read 权限"
      >
        <template #extra>
          <ElButton type="primary" @click="reload">重试</ElButton>
        </template>
      </ElResult>
    </ElCard>

    <ElCard v-else shadow="never">
      <div v-loading="loading" class="min-h-[320px]">
        <ElEmpty v-if="!loading && !items.length" description="还没有可访问的空间">
          <ElButton v-auth="'docs:space:create'" type="primary" @click="openCreate">
            新建第一个空间
          </ElButton>
        </ElEmpty>

        <div v-else class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <ElCard
            v-for="space in items"
            :key="space.id"
            shadow="hover"
            class="space-card cursor-pointer"
            @click="enterSpace(space)"
          >
            <div class="flex items-start gap-2">
              <div class="min-w-0 flex-1">
                <div class="truncate text-base font-medium" :title="space.name">
                  {{ space.name }}
                </div>
                <div class="mt-1 truncate text-xs text-gray-400">/{{ space.slug }}</div>
              </div>
              <ElTag
                size="small"
                effect="plain"
                :type="space.visibility === 'PRIVATE' ? 'warning' : 'info'"
              >
                {{ space.visibility === 'PRIVATE' ? '私有' : '内部' }}
              </ElTag>
            </div>

            <p class="mt-3 line-clamp-2 min-h-[40px] text-sm text-gray-500">
              {{ space.description || '暂无描述' }}
            </p>

            <div class="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-500">
              <span>{{ space.documentCount ?? 0 }} 篇文档</span>
              <span class="text-gray-300">|</span>
              <span>{{ space.memberCount ?? 0 }} 位成员</span>
              <ElTag size="small" :type="roleTagType(space.memberRole)" class="ml-auto">
                {{ roleLabel(space.memberRole) }}
              </ElTag>
              <ElTag v-if="space.status === 'DISABLED'" size="small" type="info">已停用</ElTag>
            </div>
          </ElCard>
        </div>
      </div>
    </ElCard>

    <ElDialog v-model="createVisible" title="新建空间" width="520px">
      <ElForm ref="formRef" :model="form" label-width="90px">
        <ElFormItem label="名称" required>
          <ElInput v-model="form.name" maxlength="100" show-word-limit @input="handleNameInput" />
        </ElFormItem>
        <ElFormItem label="Slug" required>
          <ElInput
            v-model="form.slug"
            placeholder="小写字母/数字/连字符，如 product-docs"
            maxlength="50"
            @input="slugTouched = true"
          />
          <div class="mt-1 text-xs text-gray-400">
            2-50 位，小写字母或数字开头，创建后不可修改。
          </div>
        </ElFormItem>
        <ElFormItem label="可见性">
          <ElRadioGroup v-model="form.visibility">
            <ElRadio value="INTERNAL">内部公开</ElRadio>
            <ElRadio value="PRIVATE">仅成员</ElRadio>
          </ElRadioGroup>
        </ElFormItem>
        <ElFormItem label="描述">
          <ElInput
            v-model="form.description"
            type="textarea"
            :rows="3"
            maxlength="500"
            show-word-limit
            placeholder="这个空间用来放什么？"
          />
        </ElFormItem>
      </ElForm>
      <template #footer>
        <ElButton @click="createVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="saving" @click="submitCreate">创建</ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<script setup lang="ts">
  import { onMounted, reactive, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { ElMessage, type FormInstance } from 'element-plus'
  import { fetchCreateDocSpace, fetchGetDocNotifications, fetchGetDocSpaces } from '@/api/docs'
  import type { DocSpace, DocSpaceMemberRole, DocSpaceVisibility } from '@harness/contracts'
  import { isHttpError } from '@/utils/http/error'

  defineOptions({ name: 'DocsSpaces' })

  const router = useRouter()

  const loading = ref(false)
  const saving = ref(false)
  const forbidden = ref(false)
  const items = ref<DocSpace[]>([])
  const unreadCount = ref(0)

  const createVisible = ref(false)
  const formRef = ref<FormInstance>()
  const slugTouched = ref(false)
  const form = reactive({
    name: '',
    slug: '',
    visibility: 'INTERNAL' as DocSpaceVisibility,
    description: ''
  })

  const roleLabel = (role: DocSpaceMemberRole | null | undefined): string => {
    if (role === 'OWNER') return '所有者'
    if (role === 'EDITOR') return '编辑者'
    if (role === 'VIEWER') return '只读'
    return '公开访问'
  }

  const roleTagType = (
    role: DocSpaceMemberRole | null | undefined
  ): 'primary' | 'success' | 'info' | 'warning' => {
    if (role === 'OWNER') return 'warning'
    if (role === 'EDITOR') return 'success'
    if (role === 'VIEWER') return 'info'
    return 'primary'
  }

  async function reload(): Promise<void> {
    loading.value = true
    forbidden.value = false
    try {
      items.value = await fetchGetDocSpaces()
    } catch (error) {
      items.value = []
      forbidden.value = isHttpError(error) && error.code === 403
    } finally {
      loading.value = false
    }
  }

  function openCreate(): void {
    slugTouched.value = false
    Object.assign(form, {
      name: '',
      slug: '',
      visibility: 'INTERNAL',
      description: ''
    })
    createVisible.value = true
  }

  function handleNameInput(value: string): void {
    if (slugTouched.value) return
    form.slug = value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50)
  }

  async function submitCreate(): Promise<void> {
    if (!form.name.trim()) {
      ElMessage.warning('请填写空间名称')
      return
    }
    if (!/^[a-z0-9][a-z0-9-]{1,49}$/.test(form.slug)) {
      ElMessage.warning('slug 需以小写字母或数字开头，仅含小写字母、数字与连字符，长度 2-50')
      return
    }
    saving.value = true
    try {
      const space = await fetchCreateDocSpace({
        name: form.name.trim(),
        slug: form.slug,
        visibility: form.visibility,
        description: form.description.trim() || null
      })
      ElMessage.success('空间已创建')
      createVisible.value = false
      await reload()
      if (space?.id) {
        router.push(`/docs/spaces/${space.id}`)
      }
    } finally {
      saving.value = false
    }
  }

  function enterSpace(space: DocSpace): void {
    router.push(`/docs/spaces/${space.id}`)
  }

  async function loadUnreadCount(): Promise<void> {
    try {
      unreadCount.value = (await fetchGetDocNotifications({ page: 1, size: 1 })).unreadCount
    } catch {
      unreadCount.value = 0
    }
  }

  onMounted(() => {
    void reload()
    void loadUnreadCount()
  })
</script>

<style scoped>
  .space-card {
    transition: border-color 0.15s ease;
  }

  .space-card:hover {
    border-color: var(--el-color-primary);
  }
</style>
