<!-- 登录页：对接后端 /auth/login（identifier 支持用户名或邮箱） -->
<template>
  <div class="login-page">
    <div class="login-card">
      <h1 class="login-title">天枢权限中台</h1>
      <p class="login-subtitle">NestJS + PostgreSQL + Redis + Zod</p>

      <ElForm ref="formRef" :model="form" :rules="rules" size="large" @submit.prevent>
        <ElFormItem prop="identifier">
          <ElInput v-model.trim="form.identifier" placeholder="用户名或邮箱" clearable />
        </ElFormItem>
        <ElFormItem prop="password">
          <ElInput
            v-model.trim="form.password"
            type="password"
            placeholder="密码"
            show-password
            @keyup.enter="handleSubmit"
          />
        </ElFormItem>
        <ElButton class="login-button" type="primary" :loading="loading" @click="handleSubmit">
          登 录
        </ElButton>
      </ElForm>

      <p class="login-hint">默认超级管理员：admin / 见后端 .env 中 SUPER_ADMIN_INIT_PASSWORD</p>
    </div>
  </div>
</template>

<script setup lang="ts">
  import { ref, reactive } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
  import { fetchLogin } from '@/api/auth'
  import { useUserStore } from '@/store/modules/user'
  import type { LoginPayload } from '@/types/api/contract'

  defineOptions({ name: 'Login' })

  const router = useRouter()
  const route = useRoute()
  const userStore = useUserStore()

  const formRef = ref<FormInstance>()
  const loading = ref(false)
  const form = reactive<LoginPayload>({ identifier: '', password: '' })

  const rules: FormRules = {
    identifier: [{ required: true, message: '请输入用户名或邮箱', trigger: 'blur' }],
    password: [{ required: true, message: '请输入密码', trigger: 'blur' }]
  }

  async function handleSubmit(): Promise<void> {
    if (loading.value) return
    const valid = await formRef.value?.validate().catch(() => false)
    if (!valid) return

    loading.value = true
    try {
      const result = await fetchLogin({ ...form })
      userStore.setToken(result.accessToken, result.refreshToken)
      userStore.setLoginStatus(true)
      ElMessage.success('登录成功')

      const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/'
      await router.replace(redirect)
    } catch {
      // 错误提示已由 http 层统一处理
    } finally {
      loading.value = false
    }
  }
</script>

<style scoped lang="scss">
  .login-page {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 100vh;
    background: linear-gradient(135deg, #1f2a44 0%, #2d4a7c 100%);
  }

  .login-card {
    width: 380px;
    padding: 36px 32px;
    border-radius: 14px;
    background: #fff;
    box-shadow: 0 18px 50px rgb(0 0 0 / 25%);
  }

  .login-title {
    margin: 0 0 4px;
    font-size: 22px;
    font-weight: 600;
    color: #1f2a44;
  }

  .login-subtitle {
    margin: 0 0 24px;
    font-size: 12px;
    color: #8a94a6;
  }

  .login-button {
    width: 100%;
  }

  .login-hint {
    margin: 18px 0 0;
    font-size: 12px;
    color: #a0a8b8;
    text-align: center;
  }
</style>