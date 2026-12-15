/**
 * HTTP 请求封装（对齐后端契约）
 *
 * 契约（@harness/contracts → ApiResponse）：
 *   { code, message, data, errors, requestId, timestamp }
 *   - code === 0 表示成功，失败时 code 等于 HTTP 状态码
 *   - 失败明细在 errors（zod issues / 依赖健康状态等）
 *
 * 行为约定：
 *   - 自动附加 `Authorization: Bearer <accessToken>`
 *   - 401 时用 refreshToken 单飞刷新（并发请求只发一次），成功则重放原请求
 *   - 刷新失败或仍 401 → 清理登录态并跳登录页
 *   - 成功时返回 data，失败抛 HttpError（携带 code / errors）
 */
import axios, { AxiosError, AxiosRequestConfig, AxiosResponse } from 'axios'
import { useUserStore } from '@/store/modules/user'
import { ApiStatus } from './status'
import { HttpError, showError, showSuccess } from './error'
import type { ApiResponse, AuthTokens } from '@harness/contracts'

const REQUEST_TIMEOUT = 15000
const API_BASE_URL = (import.meta.env.VITE_API_URL as string) || '/api/v1'

interface ExtendedAxiosRequestConfig extends AxiosRequestConfig {
  showErrorMessage?: boolean
  showSuccessMessage?: boolean
  /** 内部标记：401 刷新后已重放过，避免死循环 */
  _retried?: boolean
}

/** 业务客户端 */
const axiosInstance = axios.create({
  timeout: REQUEST_TIMEOUT,
  baseURL: API_BASE_URL,
  validateStatus: (status) => status >= 200 && status < 300
})

/** 裸客户端：仅用于刷新令牌，避免拦截器递归 */
const rawClient = axios.create({ timeout: REQUEST_TIMEOUT, baseURL: API_BASE_URL })

function isEnvelope(body: unknown): body is ApiResponse {
  return (
    !!body &&
    typeof body === 'object' &&
    typeof (body as ApiResponse).code === 'number' &&
    'data' in (body as object)
  )
}

/* ---------------- 令牌刷新（单飞） ---------------- */

let refreshPromise: Promise<boolean> | null = null

function refreshAccessToken(): Promise<boolean> {
  const userStore = useUserStore()
  if (!userStore.refreshToken) return Promise.resolve(false)

  if (!refreshPromise) {
    refreshPromise = rawClient
      .post<ApiResponse<AuthTokens>>('/auth/refresh', { refreshToken: userStore.refreshToken })
      .then((res) => {
        const data = res.data?.data
        if (!data?.accessToken) return false
        userStore.setToken(data.accessToken, data.refreshToken)
        return true
      })
      .catch(() => false)
      .finally(() => {
        refreshPromise = null
      })
  }
  return refreshPromise
}

let loggedOut = false

function forceLogout(): void {
  if (loggedOut) return
  loggedOut = true
  setTimeout(() => {
    useUserStore().logOut()
    loggedOut = false
  }, 300)
}

/* ---------------- 拦截器 ---------------- */

axiosInstance.interceptors.request.use((config) => {
  const { accessToken } = useUserStore()
  if (accessToken) {
    config.headers.set('Authorization', `Bearer ${accessToken}`)
  }
  if (config.data && !(config.data instanceof FormData)) {
    config.headers.set('Content-Type', 'application/json')
  }
  return config
})

axiosInstance.interceptors.response.use(
  (response: AxiosResponse) => {
    if (!isEnvelope(response.data)) return response

    const { code, message } = response.data
    if (code === 0) return response

    throw new HttpError(message || '请求失败', code, { data: response.data.errors })
  },
  async (error: AxiosError<ApiResponse>) => {
    const config = error.config as ExtendedAxiosRequestConfig | undefined
    const status = error.response?.status

    // 401：尝试刷新一次并重放
    if (status === ApiStatus.unauthorized && config && !config._retried) {
      const refreshed = await refreshAccessToken()
      if (refreshed) {
        const retryConfig = { ...config, _retried: true } as ExtendedAxiosRequestConfig
        return axiosInstance.request(retryConfig as AxiosRequestConfig)
      }
      forceLogout()
      return Promise.reject(new HttpError('登录状态已过期，请重新登录', ApiStatus.unauthorized))
    }

    if (status === ApiStatus.unauthorized) {
      forceLogout()
    }

    const body = error.response?.data
    const message = (isEnvelope(body) && body.message) || error.message || '网络请求失败'
    return Promise.reject(
      new HttpError(message, status ?? ApiStatus.error, {
        data: isEnvelope(body) ? body.errors : undefined
      })
    )
  }
)

/* ---------------- 对外请求方法 ---------------- */

async function request<T = unknown>(config: ExtendedAxiosRequestConfig): Promise<T> {
  // POST / PUT / PATCH 允许用 params 传 body，保持模板调用习惯
  if (
    ['POST', 'PUT', 'PATCH'].includes(config.method?.toUpperCase() || '') &&
    config.params &&
    !config.data
  ) {
    config.data = config.params
    config.params = undefined
  }

  try {
    const response = await axiosInstance.request<ApiResponse<T>>(config)
    const body = response.data
    if (isEnvelope(body)) {
      if (config.showSuccessMessage && body.message) showSuccess(body.message)
      return body.data as T
    }
    return body as unknown as T
  } catch (error) {
    if (error instanceof HttpError && error.code !== ApiStatus.unauthorized) {
      showError(error, config.showErrorMessage !== false)
    }
    return Promise.reject(error)
  }
}

const api = {
  get<T>(config: ExtendedAxiosRequestConfig) {
    return request<T>({ ...config, method: 'GET' })
  },
  post<T>(config: ExtendedAxiosRequestConfig) {
    return request<T>({ ...config, method: 'POST' })
  },
  put<T>(config: ExtendedAxiosRequestConfig) {
    return request<T>({ ...config, method: 'PUT' })
  },
  patch<T>(config: ExtendedAxiosRequestConfig) {
    return request<T>({ ...config, method: 'PATCH' })
  },
  del<T>(config: ExtendedAxiosRequestConfig) {
    return request<T>({ ...config, method: 'DELETE' })
  },
  request<T>(config: ExtendedAxiosRequestConfig) {
    return request<T>(config)
  }
}

export default api