import request from '@/utils/http'
import type { ApiResponse } from '@/types/api/contract'

export interface ReadinessResult {
  status: 'ok'
  components: {
    database: { status: 'ok' | 'down'; detail?: string }
    redis: { status: 'ok' | 'down'; detail?: string }
  }
  timestamp: string
}

/** 存活探针（不触碰依赖） */
export function fetchLiveness() {
  return request.get<{ status: 'ok'; env: string; uptimeSec: number; timestamp: string }>({
    url: '/health'
  })
}

/** 就绪探针（DB + Redis 连通性） */
export function fetchReadiness() {
  return request.get<ReadinessResult>({ url: '/health/ready' })
}

export type { ApiResponse }