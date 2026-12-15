<!-- 菜单权限：/system/menus（四类节点同树维护） -->
<template>
  <div class="p-4">
    <ElCard shadow="never">
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm text-gray-500">
            目录 / 页面 / 按钮 / 接口四类节点；按钮与接口必须填写权限码。
          </span>
          <div class="ml-auto">
            <ElButton v-auth="'system:menu:create'" type="success" @click="openCreate(null)">
              新增根节点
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
        <ElTableColumn label="名称" min-width="180">
          <template #default="{ row }">
            <div class="flex items-center gap-2">
              <ArtSvgIcon
                v-if="!row.parentId && row.icon"
                :icon="row.icon"
                class="text-base text-gray-500"
              />
              <span>{{ row.name }}</span>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="类型" width="90">
          <template #default="{ row }">
            <ElTag :type="typeTag(row.type)" size="small">{{ typeText(row.type) }}</ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="权限码" min-width="200">
          <template #default="{ row }">
            <code v-if="row.code" class="text-xs">{{ row.code }}</code>
            <span v-else class="text-gray-400">-</span>
          </template>
        </ElTableColumn>
        <ElTableColumn prop="path" label="路由" min-width="150">
          <template #default="{ row }">{{ row.path || '-' }}</template>
        </ElTableColumn>
        <ElTableColumn prop="component" label="组件" min-width="150">
          <template #default="{ row }">{{ row.component || '-' }}</template>
        </ElTableColumn>
        <ElTableColumn prop="sort" label="排序" width="80" />
        <ElTableColumn label="状态" width="90">
          <template #default="{ row }">
            <ElTag :type="row.status === 'ENABLED' ? 'success' : 'info'" size="small">
              {{ row.status === 'ENABLED' ? '启用' : '停用' }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="230" fixed="right">
          <template #default="{ row }">
            <ElButton
              v-auth="'system:menu:create'"
              link
              type="primary"
              :disabled="row.type === 'BUTTON' || row.type === 'API'"
              @click="openCreate(row as PermissionNode)"
            >
              新增子节点
            </ElButton>
            <ElButton v-auth="'system:menu:update'" link type="primary" @click="openEdit(row as PermissionNode)">
              编辑
            </ElButton>
            <ElButton v-auth="'system:menu:delete'" link type="danger" @click="removeNode(row as PermissionNode)">
              删除
            </ElButton>
          </template>
        </ElTableColumn>
      </ElTable>
    </ElCard>

    <ElDialog v-model="formVisible" :title="editing ? '编辑节点' : '新增节点'" width="560px">
      <ElForm :model="form" label-width="90px">
        <ElFormItem label="父节点">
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
        <ElFormItem label="类型" required>
          <ElSelect v-model="form.type" class="w-full">
            <ElOption label="目录" value="DIRECTORY" />
            <ElOption label="页面" value="MENU" />
            <ElOption label="按钮" value="BUTTON" />
            <ElOption label="接口" value="API" />
          </ElSelect>
        </ElFormItem>
        <ElFormItem label="名称" required>
          <ElInput v-model="form.name" />
        </ElFormItem>
        <ElFormItem label="权限码">
          <ElInput
            v-model="form.code"
            placeholder="如 system:user:create（按钮/接口必填）"
          />
        </ElFormItem>
        <ElFormItem v-if="form.type === 'DIRECTORY' || form.type === 'MENU'" label="路由">
          <ElInput v-model="form.path" placeholder="/system/user" />
        </ElFormItem>
        <ElFormItem v-if="form.type === 'MENU'" label="组件路径">
          <ElInput v-model="form.component" placeholder="system/user/index" />
        </ElFormItem>
        <ElFormItem v-if="!form.parentId" label="图标">
          <div class="flex w-full items-center gap-2">
            <ElSelect
              v-model="form.icon"
              filterable
              clearable
              class="flex-1"
              placeholder="选择一级菜单图标"
            >
              <ElOption
                v-for="option in MENU_ICON_OPTIONS"
                :key="option.value"
                :label="option.label"
                :value="option.value"
              >
                <div class="flex items-center gap-2">
                  <ArtSvgIcon :icon="option.value" class="text-base" />
                  <span>{{ option.label }}</span>
                  <span class="ml-auto text-xs text-gray-400">{{ option.value }}</span>
                </div>
              </ElOption>
            </ElSelect>
            <ArtSvgIcon v-if="form.icon" :icon="form.icon" class="shrink-0 text-xl text-blue-600" />
          </div>
          <div class="mt-1 text-xs text-gray-400">
            仅一级菜单展示图标；子菜单保存时会自动清空图标。
          </div>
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
  import { onMounted, reactive, ref, watch } from 'vue'
  import { ElMessage, ElMessageBox } from 'element-plus'
  import { MENU_ICON_OPTIONS } from './icon-options'
  import {
    fetchCreatePermission,
    fetchDeletePermission,
    fetchGetPermissionTree,
    fetchUpdatePermission
  } from '@/api/system-manage'
  import type {
    CreatePermissionPayload,
    PermissionNode,
    PermissionType
  } from '@/types/api/contract'

  defineOptions({ name: 'Menus' })

  const loading = ref(false)
  const saving = ref(false)
  const tree = ref<PermissionNode[]>([])

  const formVisible = ref(false)
  const editing = ref<PermissionNode | null>(null)
  const form = reactive<CreatePermissionPayload>({
    parentId: null,
    type: 'MENU',
    name: '',
    code: '',
    path: '',
    component: '',
    icon: '',
    sort: 0,
    visible: true,
    status: 'ENABLED'
  })

  // 子菜单不展示图标：父节点变化时清空，避免残留
  watch(
    () => form.parentId,
    (parentId) => {
      if (parentId) form.icon = ''
    }
  )

  const typeText = (type: PermissionType): string =>
    ({ DIRECTORY: '目录', MENU: '页面', BUTTON: '按钮', API: '接口' })[type]

  const typeTag = (type: PermissionType): 'primary' | 'success' | 'warning' | 'info' =>
    ({ DIRECTORY: 'primary', MENU: 'success', BUTTON: 'warning', API: 'info' })[type] as
      | 'primary'
      | 'success'
      | 'warning'
      | 'info'

  async function reload(): Promise<void> {
    loading.value = true
    try {
      tree.value = await fetchGetPermissionTree()
    } finally {
      loading.value = false
    }
  }

  function openCreate(parent: PermissionNode | null): void {
    editing.value = null
    Object.assign(form, {
      parentId: parent?.id ?? null,
      type: parent?.type === 'MENU' || parent?.type === 'DIRECTORY' ? 'MENU' : 'BUTTON',
      name: '',
      code: '',
      path: '',
      component: '',
      icon: '',
      sort: 0,
      visible: true,
      status: 'ENABLED'
    })
    formVisible.value = true
  }

  function openEdit(row: PermissionNode): void {
    editing.value = row
    Object.assign(form, {
      parentId: row.parentId,
      type: row.type,
      name: row.name,
      code: row.code ?? '',
      path: row.path ?? '',
      component: row.component ?? '',
      icon: row.parentId ? '' : (row.icon ?? ''),
      sort: row.sort,
      visible: row.visible,
      status: row.status
    })
    formVisible.value = true
  }

  async function submitForm(): Promise<void> {
    if ((form.type === 'BUTTON' || form.type === 'API') && !form.code) {
      ElMessage.warning('按钮与接口节点必须填写权限码')
      return
    }
    saving.value = true
    try {
      const payload: CreatePermissionPayload = {
        ...form,
        code: form.code || null,
        path: form.path || null,
        component: form.component || null,
        icon: form.parentId ? null : form.icon || null
      }
      if (editing.value) {
        await fetchUpdatePermission(editing.value.id, payload)
        ElMessage.success('已更新')
      } else {
        await fetchCreatePermission(payload)
        ElMessage.success('已创建')
      }
      formVisible.value = false
      await reload()
    } finally {
      saving.value = false
    }
  }

  async function removeNode(row: PermissionNode): Promise<void> {
    await ElMessageBox.confirm(`确认删除节点「${row.name}」？`, '提示', { type: 'warning' })
    await fetchDeletePermission(row.id)
    ElMessage.success('已删除（软删除）')
    await reload()
  }

  onMounted(reload)
</script>