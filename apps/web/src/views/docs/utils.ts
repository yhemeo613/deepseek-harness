/** 文档中心前端共享小工具（仅展示层，不含业务请求） */

export function formatDateTime(value?: string | null): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('zh-CN', { hour12: false })
}

export function formatDate(value?: string | null): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleDateString('zh-CN')
}

/** 回收站剩余天数：优先使用后端字段，否则按 purgeAt 推算（向上取整，最小 0） */
export function trashRemainingDays(purgeAt?: string | null, fallback?: number): number {
  if (typeof fallback === 'number' && Number.isFinite(fallback)) {
    return Math.max(0, Math.floor(fallback))
  }
  if (!purgeAt) return 0
  const diff = new Date(purgeAt).getTime() - Date.now()
  if (Number.isNaN(diff)) return 0
  return Math.max(0, Math.ceil(diff / (24 * 60 * 60 * 1000)))
}

/** 触发浏览器下载 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

/** 从 activities.detail 中读取原目录/路径 */
export function activityPath(activity: {
  document?: { path?: string } | null
  detail?: Record<string, unknown> | null
}): string {
  const detail = activity.detail ?? {}
  // MOVE/RENAME 的 detail 含 from/to，优先展示新路径；DELETE 用 detail.path
  const candidates = [detail.path, detail.to, detail.oldPath, detail.from]
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate) return candidate
    if (candidate && typeof candidate === 'object') {
      const path = (candidate as { path?: unknown }).path
      if (typeof path === 'string' && path) return path
    }
  }
  return activity.document?.path ?? ''
}

/** 把目录全路径拆成面包屑段 */
export function pathSegments(path?: string | null): string[] {
  if (!path) return []
  return path.split('/').filter(Boolean)
}

/** 文件名展示：name + ext（后端 name 不含扩展名） */
export function documentFileName(name: string, ext?: string | null): string {
  if (!ext) return name
  if (name.toLowerCase().endsWith(`.${ext.toLowerCase()}`)) return name
  return `${name}.${ext}`
}

/** 支持上传并通过预览接口解析的文件扩展名 */
export const DOC_UPLOAD_EXTS = ['docx', 'pdf', 'xlsx', 'pptx', 'md', 'txt'] as const

/** file input 的 accept 属性 */
export const DOC_UPLOAD_ACCEPT = DOC_UPLOAD_EXTS.map((ext) => `.${ext}`).join(',')

export function isDocUploadExt(ext?: string | null): boolean {
  if (!ext) return false
  return (DOC_UPLOAD_EXTS as readonly string[]).includes(ext.toLowerCase())
}

/** 从文件名提取小写扩展名；无扩展名返回空串 */
export function fileExtOf(filename: string): string {
  const index = filename.lastIndexOf('.')
  if (index <= 0 || index === filename.length - 1) return ''
  return filename.slice(index + 1).toLowerCase()
}
