<!-- 组织架构：/system/orgs（部门树 CRUD，后端保证防环与删除保护） -->
<template>
  <div class="p-4">
    <ElCard shadow="never">
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm text-gray-500">部门树；删除前需无子部门与成员。</span>
          <div class="ml-auto">
            <ElButton v-auth="'system:org:create'" type="success" @click="openCreate(null)">
              新增根部门
            </ElButton>
          </div>
        </div>
      </template>

      <ElTable
        v-loading="loading"
        :data="tree"
        row-key="id"
        border
        default-expand-all
        :tree-props="{ children: 'children' }"
      >
        <ElTableColumn prop="name" label="部门名称" min-width="200" />
        <ElTableColumn prop="code" label="编码" width="180" />
        <ElTableColumn prop="sort" label="排序" width="90" />
        <ElTableColumn label="状态" width="100">
          <template #default="{ row }">
            <ElTag :type="row.status === 'ENABLED' ? 'success' : 'info'" size="small">
              {{ row.status === 'ENABLED' ? '启用' : '停用' }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="220" fixed="right">
          <template #default="{ row }">
            <ElButton v-auth="'system:org:create'" link type="primary" @click="openCreate(row as OrgNode)">
              新增子部门
            </ElButton>
            <ElButton v-auth="'system:org:update'" link type="primary" @click="openEdit(row as OrgNode)">
              编辑
            </ElButton>
            <ElButton v-auth="'system:org:delete'" link type="danger" @click="removeOrg(row as OrgNode)">
              删除
            </ElButton>
          </template>
        </ElTableColumn>
      </ElTable>
    </ElCard>

    <ElDialog v-model="formVisible" :title="editing ? '编辑部门' : '新增部门'" width="500px">
      <ElForm :model="form" label-width="90px">
        <ElFormItem label="上级部门">
          <ElTreeSelect
            v-model="form.parentId"
            :data="tree"
            node-key="id"
            check-strictly
            clearable
            class="w-full"
            :props="{ label: 'name', children: 'children' }"
          />
        </ElFormItem>
        <ElFormItem label="名称" required>
          <ElInput v-model="form.name" />
        </ElFormItem>
        <ElFormItem label="编码" required>
          <ElInput v-model="form.code" placeholder="大写字母开头，如 RD-PLATFORM" />
        </ElFormItem>
        <ElFormItem label="排序">
          <ElInputNumber v-model="form.sort" :min="0" :max="9999" />
        </ElFormItem>
        <ElFormItem label="状态">
          <ElSelect v-model="form.status" class="w-full">
            <ElOption label="启用" value="ENABLED" />
            <ElOption label="停用" value="DISABLED" />
          </ElSelect>
        </ElFormItem>
      </ElForm>
      <template #footer>
        <ElButton @click="formVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="saving" @click="submitForm">保存</ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<script setup lang="ts">
  import { onMounted, reactive, ref } from 'vue'
  import { ElMessage, ElMessageBox } from 'element-plus'
  import {
    fetchCreateOrg,
    fetchDeleteOrg,
    fetchGetOrgTree,
    fetchUpdateOrg
  } from '@/api/system-manage'
  import type { CreateOrgPayload, OrgNode } from '@/types/api/contract'

  defineOptions({ name: 'Org' })

  const loading = ref(false)
  const saving = ref(false)
  const tree = ref<OrgNode[]>([])

  const formVisible = ref(false)
  const editing = ref<OrgNode | null>(null)
  const form = reactive<CreateOrgPayload>({
    name: '',
    code: '',
    parentId: null,
    sort: 0,
    status: 'ENABLED'
  })

  async function reload(): Promise<void> {
    loading.value = true
    try {
      tree.value = await fetchGetOrgTree()
    } finally {
      loading.value = false
    }
  }

  function openCreate(parent: OrgNode | null): void {
    editing.value = null
    Object.assign(form, {
      name: '',
      code: '',
      parentId: parent?.id ?? null,
      sort: 0,
      status: 'ENABLED'
    })
    formVisible.value = true
  }

  function openEdit(row: OrgNode): void {
    editing.value = row
    Object.assign(form, {
      name: row.name,
      code: row.code,
      parentId: row.parentId,
      sort: row.sort,
      status: row.status
    })
    formVisible.value = true
  }

  async function submitForm(): Promise<void> {
    saving.value = true
    try {
      if (editing.value) {
        await fetchUpdateOrg(editing.value.id, { ...form })
        ElMessage.success('已更新')
      } else {
        await fetchCreateOrg({ ...form })
        ElMessage.success('已创建')
      }
      formVisible.value = false
      await reload()
    } finally {
      saving.value = false
    }
  }

  async function removeOrg(row: OrgNode): Promise<void> {
    await ElMessageBox.confirm(`确认删除部门「${row.name}」？`, '提示', { type: 'warning' })
    await fetchDeleteOrg(row.id)
    ElMessage.success('已删除（软删除）')
    await reload()
  }

  onMounted(reload)
</script>