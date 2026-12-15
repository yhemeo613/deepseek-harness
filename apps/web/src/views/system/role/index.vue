<!-- 角色管理：/system/roles（列表 / 创建 / 编辑 / 删除 / 授权） -->
<template>
  <div class="p-4">
    <ElCard shadow="never">
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <ElInput v-model="query.q" placeholder="角色名/编码" clearable class="!w-56" />
          <ElSelect v-model="query.status" placeholder="状态" clearable class="!w-32">
            <ElOption label="启用" value="ENABLED" />
            <ElOption label="停用" value="DISABLED" />
          </ElSelect>
          <ElButton type="primary" @click="reload">查询</ElButton>
          <ElButton @click="resetQuery">重置</ElButton>
          <ElButton v-auth="'system:role:create'" type="success" @click="openCreate">
            新增角色
          </ElButton>
        </div>
      </template>

      <ElTable v-loading="loading" :data="items" border stripe>
        <ElTableColumn prop="code" label="编码" width="150" />
        <ElTableColumn prop="name" label="名称" width="140" />
        <ElTableColumn label="数据范围" width="150">
          <template #default="{ row }">{{ dataScopeText(row.dataScope) }}</template>
        </ElTableColumn>
        <ElTableColumn label="成员数" width="90">
          <template #default="{ row }">{{ row.userCount ?? 0 }}</template>
        </ElTableColumn>
        <ElTableColumn label="权限数" width="90">
          <template #default="{ row }">{{ row.permissionCount ?? 0 }}</template>
        </ElTableColumn>
        <ElTableColumn label="类型" width="90">
          <template #default="{ row }">
            <ElTag :type="row.isBuiltin ? 'warning' : 'info'" size="small">
              {{ row.isBuiltin ? '内置' : '自定义' }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="状态" width="90">
          <template #default="{ row }">
            <ElTag :type="row.status === 'ENABLED' ? 'success' : 'info'" size="small">
              {{ row.status === 'ENABLED' ? '启用' : '停用' }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn prop="remark" label="备注" min-width="160" show-overflow-tooltip />
        <ElTableColumn label="操作" width="260" fixed="right">
          <template #default="{ row }">
            <ElButton
              v-auth="'system:role:update'"
              link
              type="primary"
              :disabled="row.isBuiltin"
              @click="openEdit(row as Role)"
            >
              编辑
            </ElButton>
            <ElButton v-auth="'system:role:assign'" link type="primary" @click="openGrant(row as Role)">
              授权
            </ElButton>
            <ElButton
              v-auth="'system:role:delete'"
              link
              type="danger"
              :disabled="row.isBuiltin"
              @click="removeRole(row as Role)"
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

    <!-- 新增 / 编辑 -->
    <ElDialog v-model="formVisible" :title="editing ? '编辑角色' : '新增角色'" width="520px">
      <ElForm :model="form" label-width="90px">
        <ElFormItem label="编码" required>
          <ElInput v-model="form.code" :disabled="!!editing?.isBuiltin" placeholder="如 auditor" />
        </ElFormItem>
        <ElFormItem label="名称" required>
          <ElInput v-model="form.name" :disabled="!!editing?.isBuiltin" />
        </ElFormItem>
        <ElFormItem label="数据范围">
          <ElSelect v-model="form.dataScope" class="w-full">
            <ElOption
              v-for="scope in DATA_SCOPES"
              :key="scope.value"
              :label="scope.label"
              :value="scope.value"
            />
          </ElSelect>
        </ElFormItem>
        <ElFormItem label="状态">
          <ElSelect v-model="form.status" class="w-full">
            <ElOption label="启用" value="ENABLED" />
            <ElOption label="停用" value="DISABLED" />
          </ElSelect>
        </ElFormItem>
        <ElFormItem label="备注">
          <ElInput v-model="form.remark" type="textarea" :rows="2" />
        </ElFormItem>
      </ElForm>
      <template #footer>
        <ElButton @click="formVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="saving" @click="submitForm">保存</ElButton>
      </template>
    </ElDialog>

    <!-- 授权 -->
    <ElDialog v-model="grantVisible" title="角色授权" width="520px">
      <div class="mb-2 text-sm text-gray-500">
        勾选权限码后保存；变更立即生效（后端 perm 版本号失效缓存）。
      </div>
      <ElTree
        ref="treeRef"
        :data="permissionTree"
        node-key="id"
        show-checkbox
        default-expand-all
        :props="{ label: 'name', children: 'children' }"
      >
        <template #default="{ data }">
          <span>
            {{ data.name }}
            <ElTag size="small" class="ml-2" type="info">{{ typeText(data.type) }}</ElTag>
            <code v-if="data.code" class="ml-2 text-xs text-gray-400">{{ data.code }}</code>
          </span>
        </template>
      </ElTree>
      <template #footer>
        <ElButton @click="grantVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="saving" @click="submitGrant">保存</ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<script setup lang="ts">
  import { onMounted, reactive, ref } from 'vue'
  import { ElMessage, ElMessageBox, type TreeInstance } from 'element-plus'
  import {
    fetchAssignRolePermissions,
    fetchCreateRole,
    fetchDeleteRole,
    fetchGetPermissionTree,
    fetchGetRoleDetail,
    fetchGetRoleList,
    fetchUpdateRole
  } from '@/api/system-manage'
  import type {
    CreateRolePayload,
    DataScope,
    PermissionNode,
    Role
  } from '@/types/api/contract'

  defineOptions({ name: 'Role' })

  const DATA_SCOPES: Array<{ label: string; value: DataScope }> = [
    { label: '全部数据', value: 'ALL' },
    { label: '本部门及以下', value: 'ORG_AND_CHILDREN' },
    { label: '仅本部门', value: 'ORG_ONLY' },
    { label: '仅本人', value: 'SELF' },
    { label: '自定义', value: 'CUSTOM' }
  ]

  const loading = ref(false)
  const saving = ref(false)
  const items = ref<Role[]>([])
  const total = ref(0)
  const query = reactive({
    q: '',
    status: undefined as 'ENABLED' | 'DISABLED' | undefined,
    page: 1,
    size: 20
  })

  const formVisible = ref(false)
  const editing = ref<Role | null>(null)
  const form = reactive<CreateRolePayload>({
    code: '',
    name: '',
    dataScope: 'SELF',
    status: 'ENABLED',
    remark: ''
  })

  const grantVisible = ref(false)
  const grantTarget = ref<Role | null>(null)
  const permissionTree = ref<PermissionNode[]>([])
  const treeRef = ref<TreeInstance>()

  const dataScopeText = (value: DataScope): string =>
    DATA_SCOPES.find((item) => item.value === value)?.label ?? value

  const typeText = (type: string): string =>
    ({ DIRECTORY: '目录', MENU: '页面', BUTTON: '按钮', API: '接口' })[type] ?? type

  async function reload(): Promise<void> {
    loading.value = true
    try {
      const result = await fetchGetRoleList({
        page: query.page,
        size: query.size,
        q: query.q || undefined,
        status: query.status
      })
      items.value = result.items
      total.value = result.meta.total
    } finally {
      loading.value = false
    }
  }

  function resetQuery(): void {
    query.q = ''
    query.status = undefined
    query.page = 1
    void reload()
  }

  function openCreate(): void {
    editing.value = null
    Object.assign(form, {
      code: '',
      name: '',
      dataScope: 'SELF',
      status: 'ENABLED',
      remark: ''
    })
    formVisible.value = true
  }

  function openEdit(row: Role): void {
    editing.value = row
    Object.assign(form, {
      code: row.code,
      name: row.name,
      dataScope: row.dataScope,
      status: row.status,
      remark: row.remark ?? ''
    })
    formVisible.value = true
  }

  async function submitForm(): Promise<void> {
    saving.value = true
    try {
      if (editing.value) {
        await fetchUpdateRole(editing.value.id, {
          code: editing.value.isBuiltin ? undefined : form.code,
          name: editing.value.isBuiltin ? undefined : form.name,
          dataScope: form.dataScope,
          status: form.status,
          remark: form.remark
        })
        ElMessage.success('已更新')
      } else {
        await fetchCreateRole(form)
        ElMessage.success('已创建')
      }
      formVisible.value = false
      await reload()
    } finally {
      saving.value = false
    }
  }

  async function removeRole(row: Role): Promise<void> {
    await ElMessageBox.confirm(`确认删除角色「${row.name}」？`, '提示', { type: 'warning' })
    await fetchDeleteRole(row.id)
    ElMessage.success('已删除（软删除）')
    await reload()
  }

  async function openGrant(row: Role): Promise<void> {
    grantTarget.value = row
    if (!permissionTree.value.length) {
      permissionTree.value = await fetchGetPermissionTree()
    }
    const detail = await fetchGetRoleDetail(row.id)
    grantVisible.value = true
    await Promise.resolve()
    treeRef.value?.setCheckedKeys(detail.permissionIds, false)
  }

  async function submitGrant(): Promise<void> {
    if (!grantTarget.value) return
    saving.value = true
    try {
      const checked = (treeRef.value?.getCheckedKeys(false) ?? []) as string[]
      const half = (treeRef.value?.getHalfCheckedKeys() ?? []) as string[]
      await fetchAssignRolePermissions(grantTarget.value.id, [...checked, ...half])
      ElMessage.success('授权已保存，立即生效')
      grantVisible.value = false
      await reload()
    } finally {
      saving.value = false
    }
  }

  onMounted(reload)
</script>