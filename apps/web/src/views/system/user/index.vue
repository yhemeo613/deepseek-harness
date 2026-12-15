<!-- 成员管理：/system/users（分页 / 创建 / 编辑 / 角色 / 启停 / 重置密码 / 删除） -->
<template>
  <div class="p-4">
    <div class="flex flex-col gap-4 lg:flex-row">
      <!-- 左侧组织架构 -->
      <ElCard class="w-full shrink-0 lg:w-[280px]" shadow="never">
        <template #header>
          <div class="flex items-center justify-between">
            <span class="text-sm font-medium">组织架构</span>
            <ElTag size="small" type="info" effect="plain">{{ total }} 人</ElTag>
          </div>
        </template>

        <ElInput
          v-model="orgFilter"
          placeholder="搜索部门"
          clearable
          size="small"
          class="mb-2"
        />
        <div class="org-tree-panel">
          <ElTree
            ref="orgTreeRef"
            :data="orgTreeData"
            node-key="id"
            :props="{ label: 'name', children: 'children' }"
            default-expand-all
            highlight-current
            :current-node-key="currentOrgKey"
            :expand-on-click-node="false"
            :filter-node-method="filterOrgNode"
            @node-click="handleOrgClick"
          />
        </div>
      </ElCard>

      <!-- 右侧成员列表 -->
      <ElCard class="min-w-0 flex-1" shadow="never">
        <template #header>
          <div class="flex flex-wrap items-center gap-2">
            <ElInput v-model="query.q" placeholder="用户名/姓名/邮箱" clearable class="!w-56" />
            <ElSelect v-model="query.isActive" placeholder="状态" clearable class="!w-32">
              <ElOption label="启用" :value="true" />
              <ElOption label="禁用" :value="false" />
            </ElSelect>
            <ElButton type="primary" @click="reload">查询</ElButton>
            <ElButton @click="resetQuery">重置</ElButton>
            <div class="flex-1" />
            <span class="text-xs text-gray-400">当前：{{ currentOrgName }}</span>
            <ElButton v-auth="'system:user:create'" type="success" @click="openCreate">
              新增成员
            </ElButton>
          </div>
        </template>

      <ElTable v-loading="loading" :data="items" border stripe>
        <ElTableColumn label="用户名" width="130">
          <template #default="{ row }">{{ row.username || '-' }}</template>
        </ElTableColumn>
        <ElTableColumn label="姓名" width="120">
          <template #default="{ row }">{{ row.name || '-' }}</template>
        </ElTableColumn>
        <ElTableColumn prop="email" label="邮箱" min-width="190" />
        <ElTableColumn label="部门" width="130">
          <template #default="{ row }">{{ row.org?.name || '-' }}</template>
        </ElTableColumn>
        <ElTableColumn label="角色" min-width="150">
          <template #default="{ row }">
            <ElTag v-for="role in row.roles" :key="role.id" size="small" class="mr-1">
              {{ role.name }}
            </ElTag>
            <span v-if="!row.roles?.length" class="text-gray-400">-</span>
          </template>
        </ElTableColumn>
        <ElTableColumn label="状态" width="90">
          <template #default="{ row }">
            <ElTag :type="row.isActive ? 'success' : 'info'" size="small">
              {{ row.isActive ? '启用' : '禁用' }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="创建时间" width="180">
          <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="330" fixed="right">
          <template #default="{ row }">
            <ElButton v-auth="'system:user:update'" link type="primary" @click="openEdit(row as SystemUser)">
              编辑
            </ElButton>
            <ElButton v-auth="'system:user:assign'" link type="primary" @click="openRoles(row as SystemUser)">
              分配角色
            </ElButton>
            <ElButton
              v-auth="'system:user:reset-password'"
              link
              type="warning"
              @click="openReset(row as SystemUser)"
            >
              重置密码
            </ElButton>
            <ElButton
              v-auth="'system:user:update'"
              link
              :type="row.isActive ? 'info' : 'success'"
              :disabled="row.isBuiltin"
              @click="toggleStatus(row as SystemUser)"
            >
              {{ row.isActive ? '禁用' : '启用' }}
            </ElButton>
            <ElButton
              v-auth="'system:user:delete'"
              link
              type="danger"
              :disabled="row.isBuiltin"
              @click="removeUser(row as SystemUser)"
            >
              删除
            </ElButton>
          </template>
        </ElTableColumn>
      </ElTable>

      <div class="mt-3 flex justify-end">
        <ElPagination
          v-model:current-page="query.page"
          v-model:page-size="query.size"
          :total="total"
          :page-sizes="[10, 20, 50]"
          layout="total, sizes, prev, pager, next"
          @current-change="reload"
          @size-change="reload"
        />
      </div>
      </ElCard>
    </div>

    <!-- 新增 / 编辑 -->
    <ElDialog v-model="formVisible" :title="editing ? '编辑成员' : '新增成员'" width="520px">
      <ElForm ref="formRef" :model="form" label-width="90px">
        <ElFormItem v-if="!editing" label="用户名">
          <ElInput v-model="form.username" placeholder="字母开头，3-50 位" />
        </ElFormItem>
        <ElFormItem label="邮箱" required>
          <ElInput v-model="form.email" placeholder="name@example.com" />
        </ElFormItem>
        <ElFormItem v-if="!editing" label="初始密码" required>
          <ElInput v-model="form.password" type="password" show-password />
        </ElFormItem>
        <ElFormItem label="姓名">
          <ElInput v-model="form.name" />
        </ElFormItem>
        <!-- 已从左侧组织树选定部门时，新增直接继承，不再重复选择 -->
        <ElFormItem v-if="editing || !query.orgId" label="部门">
          <ElSelect v-model="form.orgId" clearable class="w-full">
            <ElOption v-for="org in orgOptions" :key="org.id" :label="org.name" :value="org.id" />
          </ElSelect>
        </ElFormItem>
        <ElFormItem v-else label="部门">
          <span class="text-sm text-gray-600">{{ currentOrgName }}</span>
        </ElFormItem>
        <ElFormItem v-if="!editing" label="角色">
          <ElSelect v-model="form.roleIds" multiple class="w-full">
            <ElOption
              v-for="role in roleOptions"
              :key="role.id"
              :label="role.name"
              :value="role.id"
            />
          </ElSelect>
        </ElFormItem>
      </ElForm>
      <template #footer>
        <ElButton @click="formVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="saving" @click="submitForm">保存</ElButton>
      </template>
    </ElDialog>

    <!-- 分配角色 -->
    <ElDialog v-model="rolesVisible" title="分配角色" width="440px">
      <ElSelect v-model="selectedRoleIds" multiple class="w-full">
        <ElOption v-for="role in roleOptions" :key="role.id" :label="role.name" :value="role.id" />
      </ElSelect>
      <template #footer>
        <ElButton @click="rolesVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="saving" @click="submitRoles">保存</ElButton>
      </template>
    </ElDialog>

    <!-- 重置密码 -->
    <ElDialog v-model="resetVisible" title="重置密码" width="420px">
      <ElInput
        v-model="newPassword"
        type="password"
        show-password
        placeholder="≥8 位且含字母与数字"
      />
      <template #footer>
        <ElButton @click="resetVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="saving" @click="submitReset">确认</ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<script setup lang="ts">
  import { computed, onMounted, reactive, ref, watch } from 'vue'
  import { ElMessage, ElMessageBox, type FormInstance, type TreeInstance } from 'element-plus'
  import {
    fetchAssignUserRoles,
    fetchCreateUser,
    fetchDeleteUser,
    fetchGetOrgTree,
    fetchGetRoleList,
    fetchGetUserList,
    fetchResetUserPassword,
    fetchUpdateUser,
    fetchUpdateUserStatus
  } from '@/api/system-manage'
  import type { CreateSystemUserPayload, OrgNode, Role, SystemUser } from '@/types/api/contract'

  defineOptions({ name: 'User' })

  interface OrgTreeOption {
    id: string
    name: string
    children?: OrgTreeOption[]
  }

  const loading = ref(false)
  const saving = ref(false)
  const items = ref<SystemUser[]>([])
  const total = ref(0)
  const query = reactive({
    q: '',
    orgId: undefined as string | undefined,
    isActive: undefined as boolean | undefined,
    page: 1,
    size: 20
  })

  const orgOptions = ref<Array<{ id: string; name: string }>>([])
  const roleOptions = ref<Role[]>([])

  const orgTreeRef = ref<TreeInstance>()
  const orgTreeData = ref<OrgTreeOption[]>([])
  const orgFilter = ref('')
  const currentOrgKey = ref('__all__')

  const currentOrgName = computed(() =>
    query.orgId
      ? (orgOptions.value.find((org) => org.id === query.orgId)?.name ?? '全部成员')
      : '全部成员'
  )

  const formRef = ref<FormInstance>()
  const formVisible = ref(false)
  const editing = ref<SystemUser | null>(null)
  const form = reactive<CreateSystemUserPayload & { roleIds?: string[] }>({
    username: '',
    email: '',
    password: '',
    name: '',
    orgId: null,
    roleIds: []
  })

  const rolesVisible = ref(false)
  const selectedRoleIds = ref<string[]>([])
  const roleTarget = ref<SystemUser | null>(null)

  const resetVisible = ref(false)
  const newPassword = ref('')
  const resetTarget = ref<SystemUser | null>(null)

  const formatTime = (value: string): string => (value ? new Date(value).toLocaleString() : '-')

  const flattenOrg = (
    nodes: OrgNode[],
    acc: Array<{ id: string; name: string }> = []
  ): Array<{ id: string; name: string }> => {
    for (const node of nodes) {
      acc.push({ id: node.id, name: node.name })
      if (node.children?.length) flattenOrg(node.children, acc)
    }
    return acc
  }

  function toOrgTreeOptions(nodes: OrgNode[]): OrgTreeOption[] {
    return nodes.map((node) => ({
      id: node.id,
      name: node.name,
      children: node.children?.length ? toOrgTreeOptions(node.children) : undefined
    }))
  }

  function filterOrgNode(value: string, data: Record<string, unknown>): boolean {
    return !value || String(data.name ?? '').includes(value)
  }

  watch(orgFilter, (value) => {
    orgTreeRef.value?.filter(value)
  })

  function handleOrgClick(raw: Record<string, unknown>): void {
    const data = raw as unknown as OrgTreeOption
    currentOrgKey.value = data.id
    query.orgId = data.id === '__all__' ? undefined : data.id
    query.page = 1
    void reload()
  }

  async function reload(): Promise<void> {
    loading.value = true
    try {
      const result = await fetchGetUserList({
        page: query.page,
        size: query.size,
        q: query.q || undefined,
        orgId: query.orgId || undefined,
        isActive: query.isActive
      })
      items.value = result.items
      total.value = result.meta.total
    } finally {
      loading.value = false
    }
  }

  function resetQuery(): void {
    query.q = ''
    query.orgId = undefined
    query.isActive = undefined
    query.page = 1
    currentOrgKey.value = '__all__'
    orgTreeRef.value?.setCurrentKey('__all__')
    void reload()
  }

  function openCreate(): void {
    editing.value = null
    Object.assign(form, {
      username: '',
      email: '',
      password: '',
      name: '',
      // 左侧组织树已选中具体部门时直接继承，避免重复选择
      orgId: query.orgId ?? null,
      roleIds: []
    })
    formVisible.value = true
  }

  function openEdit(row: SystemUser): void {
    editing.value = row
    Object.assign(form, {
      username: row.username ?? '',
      email: row.email,
      password: '',
      name: row.name ?? '',
      orgId: row.org?.id ?? null
    })
    formVisible.value = true
  }

  async function submitForm(): Promise<void> {
    saving.value = true
    try {
      if (editing.value) {
        await fetchUpdateUser(editing.value.id, {
          email: form.email,
          name: form.name || null,
          orgId: form.orgId ?? null
        })
        ElMessage.success('已更新')
      } else {
        await fetchCreateUser({
          username: form.username || undefined,
          email: form.email,
          password: form.password,
          name: form.name || undefined,
          orgId: form.orgId ?? null,
          roleIds: form.roleIds?.length ? form.roleIds : undefined
        })
        ElMessage.success('已创建')
      }
      formVisible.value = false
      await reload()
    } finally {
      saving.value = false
    }
  }

  function openRoles(row: SystemUser): void {
    roleTarget.value = row
    selectedRoleIds.value = row.roles.map((role) => role.id)
    rolesVisible.value = true
  }

  async function submitRoles(): Promise<void> {
    if (!roleTarget.value) return
    saving.value = true
    try {
      await fetchAssignUserRoles(roleTarget.value.id, selectedRoleIds.value)
      ElMessage.success('角色已更新')
      rolesVisible.value = false
      await reload()
    } finally {
      saving.value = false
    }
  }

  function openReset(row: SystemUser): void {
    resetTarget.value = row
    newPassword.value = ''
    resetVisible.value = true
  }

  async function submitReset(): Promise<void> {
    if (!resetTarget.value) return
    saving.value = true
    try {
      await fetchResetUserPassword(resetTarget.value.id, newPassword.value)
      ElMessage.success('密码已重置')
      resetVisible.value = false
    } finally {
      saving.value = false
    }
  }

  async function toggleStatus(row: SystemUser): Promise<void> {
    await fetchUpdateUserStatus(row.id, !row.isActive)
    ElMessage.success('状态已更新')
    await reload()
  }

  async function removeUser(row: SystemUser): Promise<void> {
    await ElMessageBox.confirm(`确认删除成员「${row.name || row.email}」？`, '提示', {
      type: 'warning'
    })
    await fetchDeleteUser(row.id)
    ElMessage.success('已删除（软删除）')
    await reload()
  }

  onMounted(async () => {
    const [orgTree, roles] = await Promise.all([
      fetchGetOrgTree().catch(() => [] as OrgNode[]),
      fetchGetRoleList({ page: 1, size: 100 }).catch(() => ({
        items: [] as Role[],
        meta: { page: 1, size: 100, total: 0, totalPages: 1, hasNext: false }
      }))
    ])
    orgOptions.value = flattenOrg(orgTree)
    orgTreeData.value = [
      { id: '__all__', name: '全部成员', children: toOrgTreeOptions(orgTree) }
    ]
    roleOptions.value = roles.items
    await reload()
  })
</script>

<style scoped>
  .org-tree-panel {
    min-height: 420px;
    max-height: calc(100vh - 320px);
    overflow: auto;
  }
</style>