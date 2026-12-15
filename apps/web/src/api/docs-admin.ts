import request from '@/utils/http'
import type { DocAdminSettings, DocAdminStats } from '@harness/contracts'

/** 孤儿 blob 清理结果：dry-run 不返回 deleted */
export interface DocsCleanupOrphansResult {
  dryRun: boolean
  candidates: number
  bytes: number
  deleted?: number
}

/** 搜索索引重放结果 */
export interface DocsReindexResult {
  scanned: number
  indexed: number
  skipped: number
}

/** 到期回收站清理结果 */
export interface DocsPurgeExpiredResult {
  purged: number
  scanned: number
  failed: number
}

/* ---------------- 管理端（P3-418） ---------------- */

export function fetchGetDocsAdminStats() {
  return request.get<DocAdminStats>({ url: '/docs/admin/stats' })
}

export function fetchGetDocsAdminSettings() {
  return request.get<DocAdminSettings>({ url: '/docs/admin/settings' })
}

export function fetchUpdateDocsAdminSettings(params: Partial<DocAdminSettings>) {
  return request.patch<DocAdminSettings>({ url: '/docs/admin/settings', params })
}

/** 孤儿 blob 清理：dryRun 默认 true，只有显式 false 才执行删除 */
export function fetchCleanupDocsOrphanBlobs(dryRun = true) {
  return request.post<DocsCleanupOrphansResult>({
    url: '/docs/admin/cleanup-orphans',
    params: { dryRun }
  })
}

/** 重放搜索索引（可选限定空间） */
export function fetchReindexDocsSearch(params?: { spaceId?: string }) {
  return request.post<DocsReindexResult>({
    url: '/docs/admin/reindex',
    params: params?.spaceId ? { spaceId: params.spaceId } : {}
  })
}

/** 清理到期的回收站文档（purgeAt <= now） */
export function fetchPurgeExpiredDocs() {
  return request.post<DocsPurgeExpiredResult>({ url: '/docs/admin/purge-expired' })
}
