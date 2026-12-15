import request from '@/utils/http'
import type {
  DocActivity,
  DocActivityAction,
  DocActivityQuery,
  CreateDocCommentPayload,
  DocAssetUploadResult,
  DocComment,
  DocCompareResult,
  DocDocumentDetail,
  DocDocumentListQuery,
  DocDocumentSummary,
  DocFolder,
  DocNotificationPage,
  DocPreviewResult,
  DocSearchItem,
  DocSearchQuery,
  DocSpace,
  DocSubscriptionTarget,
  DocTrashItem,
  DocTreeResult,
  DocVersion,
  CreateDocDocumentPayload,
  CreateDocFolderPayload,
  CreateDocSpacePayload,
  PageResult,
  RestoreDocVersionPayload,
  SaveDocVersionPayload,
  UpdateDocCommentPayload,
  UpdateDocDocumentPayload,
  UpdateDocFolderPayload,
  UpdateDocSpacePayload
} from '@harness/contracts'

/** 文档平台业务错误码（后端 ApiEnvelope.errorCode） */
export const DOCS_ERROR_CODES = {
  VERSION_CONFLICT: 'DOCS_409_VERSION_CONFLICT',
  DUPLICATE_CONTENT: 'DOCS_409_DUPLICATE_CONTENT',
  PATH_EXISTS: 'DOCS_409_PATH_EXISTS',
  SLUG_EXISTS: 'DOCS_409_SLUG_EXISTS',
  FOLDER_EXISTS: 'DOCS_409_FOLDER_EXISTS',
  FOLDER_NOT_EMPTY: 'DOCS_409_FOLDER_NOT_EMPTY',
  SPACE_ACCESS: 'DOCS_403_SPACE_ACCESS',
  SPACE_DISABLED: 'DOCS_403_SPACE_DISABLED',
  FOLDER_NOT_FOUND: 'DOCS_404_FOLDER_NOT_FOUND',
  SPACE_NOT_FOUND: 'DOCS_404_SPACE_NOT_FOUND'
} as const

interface ErrorLike {
  code?: number
  message?: string
  errorCode?: string | null
  data?: unknown
  response?: { data?: unknown }
}

function readErrorCode(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null
  const candidate = (value as { errorCode?: unknown }).errorCode
  return typeof candidate === 'string' && candidate.length > 0 ? candidate : null
}

/**
 * 从请求错误中提取业务错误码。
 *
 * 兼容三种来源：错误对象自带 errorCode（axios 原始响应）、
 * HttpError.data 携带的包络、以及仅能拿到 HTTP 状态码时的文案兜底。
 */
export function getDocsErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null
  const err = error as ErrorLike
  const direct = readErrorCode(err)
  if (direct) return direct
  const fromData = readErrorCode(err.data)
  if (fromData) return fromData
  const fromResponse = readErrorCode(err.response?.data)
  if (fromResponse) return fromResponse

  if (err.code === 409) {
    if (err.message?.includes('已被他人更新')) return DOCS_ERROR_CODES.VERSION_CONFLICT
    if (err.message?.includes('内容与当前版本相同')) return DOCS_ERROR_CODES.DUPLICATE_CONTENT
  }
  if (err.code === 403 && err.message?.includes('空间')) return DOCS_ERROR_CODES.SPACE_ACCESS
  return null
}

/** 版本乐观锁冲突 */
export function isDocVersionConflict(error: unknown): boolean {
  return getDocsErrorCode(error) === DOCS_ERROR_CODES.VERSION_CONFLICT
}

/** 内容与当前版本相同（后端拒绝空保存） */
export function isDocDuplicateContent(error: unknown): boolean {
  return getDocsErrorCode(error) === DOCS_ERROR_CODES.DUPLICATE_CONTENT
}

/* ---------------- 空间 ---------------- */

export function fetchGetDocSpaces() {
  return request.get<DocSpace[]>({ url: '/docs/spaces' })
}

export function fetchCreateDocSpace(params: CreateDocSpacePayload) {
  return request.post<DocSpace>({ url: '/docs/spaces', params })
}

export function fetchGetDocSpace(id: string) {
  return request.get<DocSpace>({ url: `/docs/spaces/${id}` })
}

export function fetchUpdateDocSpace(id: string, params: UpdateDocSpacePayload) {
  return request.patch<DocSpace>({ url: `/docs/spaces/${id}`, params })
}

export function fetchDeleteDocSpace(id: string) {
  return request.del<{ id: string }>({ url: `/docs/spaces/${id}` })
}

/* ---------------- 目录 ---------------- */

export function fetchGetDocFolders(spaceId: string, parentId?: string) {
  return request.get<DocFolder[]>({
    url: `/docs/spaces/${spaceId}/folders`,
    params: parentId ? { parentId } : undefined
  })
}

export function fetchCreateDocFolder(spaceId: string, params: CreateDocFolderPayload) {
  return request.post<DocFolder>({ url: `/docs/spaces/${spaceId}/folders`, params })
}

export function fetchUpdateDocFolder(id: string, params: UpdateDocFolderPayload) {
  return request.patch<DocFolder>({ url: `/docs/folders/${id}`, params })
}

export function fetchDeleteDocFolder(id: string) {
  return request.del<{ id: string }>({ url: `/docs/folders/${id}` })
}

/* ---------------- 目录树 / 文档 ---------------- */

export function fetchGetDocTree(spaceId: string, folderId?: string) {
  return request.get<DocTreeResult>({
    url: `/docs/spaces/${spaceId}/tree`,
    params: folderId ? { folderId } : undefined
  })
}

export function fetchGetDocDocuments(spaceId: string, params: DocDocumentListQuery) {
  return request.get<PageResult<DocDocumentSummary>>({
    url: `/docs/spaces/${spaceId}/documents`,
    params: {
      page: params.page,
      size: params.size,
      folderId: params.folderId || undefined,
      q: params.q || undefined
    }
  })
}

export function fetchCreateDocDocument(
  spaceId: string,
  params: CreateDocDocumentPayload,
  options?: { silent?: boolean }
) {
  return request.post<DocDocumentDetail>({
    url: `/docs/spaces/${spaceId}/documents`,
    params,
    showErrorMessage: options?.silent !== true
  })
}

export function fetchGetDocDocument(id: string, versionId?: string) {
  return request.get<DocDocumentDetail>({
    url: `/docs/documents/${id}`,
    params: versionId ? { versionId } : undefined
  })
}

export function fetchUpdateDocDocument(
  id: string,
  params: UpdateDocDocumentPayload,
  options?: { silent?: boolean }
) {
  return request.patch<DocDocumentSummary>({
    url: `/docs/documents/${id}`,
    params,
    showErrorMessage: options?.silent !== true
  })
}

export function fetchDeleteDocDocument(id: string) {
  return request.del<{ id: string; purgeAt?: string }>({ url: `/docs/documents/${id}` })
}

/* ---------------- 版本 ---------------- */

export function fetchGetDocVersions(id: string, page = 1, size = 50) {
  return request.get<PageResult<DocVersion>>({
    url: `/docs/documents/${id}/versions`,
    params: { page, size }
  })
}

export function fetchSaveDocVersion(
  id: string,
  params: SaveDocVersionPayload,
  options?: { silent?: boolean }
) {
  return request.post<DocVersion>({
    url: `/docs/documents/${id}/versions`,
    params,
    showErrorMessage: options?.silent !== true
  })
}

export function fetchRestoreDocVersion(
  id: string,
  params: RestoreDocVersionPayload,
  options?: { silent?: boolean }
) {
  return request.post<DocVersion>({
    url: `/docs/documents/${id}/restore`,
    params,
    showErrorMessage: options?.silent !== true
  })
}

export function fetchCompareDocVersions(
  id: string,
  from: string,
  to: string,
  options?: { silent?: boolean }
) {
  return request.get<DocCompareResult>({
    url: `/docs/documents/${id}/compare`,
    params: { from, to },
    showErrorMessage: options?.silent !== true
  })
}

/** 下载当前版本或指定历史版本；返回 Blob */
export function fetchDownloadDocDocument(id: string, versionId?: string) {
  return request.get<Blob>({
    url: `/docs/documents/${id}/download`,
    params: versionId ? { versionId } : undefined,
    responseType: 'blob'
  })
}

/* ---------------- 文件上传 / 预览 ---------------- */

export interface UploadDocDocumentOptions {
  folderId?: string | null
  name?: string
  message?: string
  silent?: boolean
}

export interface UploadDocVersionParams {
  baseVersionId: string
  message?: string
}

/** 上传文件为空间内新文档（multipart），返回文档详情 */
export function fetchUploadDocDocument(
  spaceId: string,
  file: File,
  options: UploadDocDocumentOptions = {}
) {
  const formData = new FormData()
  formData.append('file', file)
  if (options.folderId) formData.append('folderId', options.folderId)
  if (options.name) formData.append('name', options.name)
  if (options.message) formData.append('message', options.message)
  return request.post<DocDocumentDetail>({
    url: `/docs/spaces/${spaceId}/documents/upload`,
    data: formData,
    timeout: 60000,
    showErrorMessage: options.silent !== true
  })
}

/** 上传文件生成文档新版本（multipart），baseVersionId 用于乐观锁 */
export function fetchUploadDocVersion(
  id: string,
  file: File,
  params: UploadDocVersionParams,
  options?: { silent?: boolean }
) {
  const formData = new FormData()
  formData.append('file', file)
  formData.append('baseVersionId', params.baseVersionId)
  if (params.message) formData.append('message', params.message)
  return request.post<DocVersion>({
    url: `/docs/documents/${id}/upload`,
    data: formData,
    timeout: 60000,
    showErrorMessage: options?.silent !== true
  })
}

/** 获取文档预览（xlsx/pptx/blocks），可指定历史版本 */
export function fetchGetDocPreview(id: string, versionId?: string, options?: { silent?: boolean }) {
  return request.get<DocPreviewResult>({
    url: `/docs/documents/${id}/preview`,
    params: versionId ? { versionId } : undefined,
    timeout: 30000,
    showErrorMessage: options?.silent !== true
  })
}

/* ---------------- 变更流 ---------------- */

export function fetchGetDocSpaceActivities(spaceId: string, params: DocActivityQuery) {
  return request.get<PageResult<DocActivity>>({
    url: `/docs/spaces/${spaceId}/activities`,
    params: {
      page: params.page,
      size: params.size,
      actorId: params.actorId || undefined,
      action: params.action || undefined,
      from: params.from || undefined,
      to: params.to || undefined
    }
  })
}

export function fetchGetDocDocumentActivities(id: string, page = 1, size = 20) {
  return request.get<PageResult<DocActivity>>({
    url: `/docs/documents/${id}/activities`,
    params: { page, size }
  })
}

/* ---------------- 回收站 ---------------- */

/** 兼容后端直接返回数组或分页包装两种形态 */
export async function fetchGetDocTrash(spaceId: string): Promise<DocTrashItem[]> {
  const result = await request.get<DocTrashItem[] | PageResult<DocTrashItem>>({
    url: `/docs/spaces/${spaceId}/trash`
  })
  if (Array.isArray(result)) return result
  return result?.items ?? []
}

export function fetchRestoreDocFromTrash(id: string) {
  return request.post<{ id: string }>({ url: `/docs/documents/${id}/restore-from-trash` })
}

export function fetchPurgeDocDocument(id: string, confirmName: string) {
  return request.del<{ id: string }>({
    url: `/docs/documents/${id}/purge`,
    data: { confirmName }
  })
}

export function fetchPurgeDocSpaceTrash(spaceId: string, confirmName: string) {
  return request.del<{ purged: number }>({
    url: `/docs/spaces/${spaceId}/trash`,
    data: { confirmName }
  })
}

/* ---------------- 富文本图片 ---------------- */

export function fetchUploadDocAsset(spaceId: string, file: File) {
  const formData = new FormData()
  formData.append('file', file)
  return request.post<DocAssetUploadResult>({
    url: `/docs/spaces/${spaceId}/assets`,
    data: formData
  })
}

/* ---------------- 全文检索 ---------------- */

export function fetchSearchDocDocuments(params: DocSearchQuery) {
  return request.get<PageResult<DocSearchItem>>({
    url: '/docs/search',
    params: {
      q: params.q,
      spaceId: params.spaceId || undefined,
      ext: params.ext || undefined,
      includeHistory: params.includeHistory !== false,
      page: params.page,
      size: params.size
    }
  })
}

/* ---------------- 评论 / 订阅 / 通知 ---------------- */

export function fetchGetDocComments(documentId: string, page = 1, size = 50) {
  return request.get<PageResult<DocComment>>({
    url: `/docs/documents/${documentId}/comments`,
    params: { page, size }
  })
}

export function fetchCreateDocComment(documentId: string, payload: CreateDocCommentPayload) {
  return request.post<DocComment>({
    url: `/docs/documents/${documentId}/comments`,
    data: payload
  })
}

export function fetchUpdateDocComment(id: string, payload: UpdateDocCommentPayload) {
  return request.patch<DocComment>({ url: `/docs/comments/${id}`, data: payload })
}

export function fetchDeleteDocComment(id: string) {
  return request.del<{ id: string }>({ url: `/docs/comments/${id}` })
}

export function fetchGetDocSubscription(targetType: DocSubscriptionTarget, targetId: string) {
  return request.get<{ subscribed: boolean }>({
    url: '/docs/subscriptions/status',
    params: { targetType, targetId }
  })
}

export function fetchSubscribeDocTarget(targetType: DocSubscriptionTarget, targetId: string) {
  return request.post<{ id: string }>({
    url: '/docs/subscriptions',
    data: { targetType, targetId }
  })
}

export function fetchUnsubscribeDocTarget(targetType: DocSubscriptionTarget, targetId: string) {
  return request.del<{ removed: number }>({
    url: '/docs/subscriptions',
    params: { targetType, targetId }
  })
}

export function fetchGetDocNotifications(params?: {
  page?: number
  size?: number
  unreadOnly?: boolean
}) {
  return request.get<DocNotificationPage>({
    url: '/docs/notifications',
    params: {
      page: params?.page ?? 1,
      size: params?.size ?? 20,
      unreadOnly: params?.unreadOnly ?? false
    }
  })
}

export function fetchMarkDocNotificationRead(id: string) {
  return request.post<{ id: string; read: boolean }>({
    url: `/docs/notifications/${id}/read`
  })
}

export function fetchMarkAllDocNotificationsRead() {
  return request.post<{ updated: number }>({ url: '/docs/notifications/read-all' })
}

/* ---------------- 展示辅助 ---------------- */

export const DOC_ACTIVITY_ACTION_LABELS: Record<DocActivityAction, string> = {
  CREATE: '新建',
  UPDATE: '更新',
  DELETE: '删除',
  RESTORE: '恢复',
  MOVE: '移动',
  RENAME: '重命名',
  PURGE: '彻底删除'
}

export const DOC_ACTIVITY_ACTION_TYPES: Record<
  DocActivityAction,
  'primary' | 'success' | 'warning' | 'danger' | 'info'
> = {
  CREATE: 'success',
  UPDATE: 'primary',
  DELETE: 'danger',
  RESTORE: 'success',
  MOVE: 'warning',
  RENAME: 'warning',
  PURGE: 'danger'
}
