import request from '@/utils/http'

/** 对比导出格式：修订版 Word 或 PDF */
export type DocCompareExportFormat = 'docx' | 'pdf'

export interface DocCompareExportParams {
  from: string
  to: string
  format: DocCompareExportFormat
}

/**
 * 导出两个版本的对比结果（二进制流）。
 *
 * 后端直接返回附件流，不套 ApiResponse 包络；错误时仍以 JSON 包络返回，
 * 调用方按 HttpError.code 区分 400/403/503 等场景。
 */
export function fetchExportDocCompare(documentId: string, params: DocCompareExportParams) {
  return request.get<Blob>({
    url: `/docs/documents/${documentId}/compare/export`,
    params: {
      from: params.from,
      to: params.to,
      format: params.format
    },
    responseType: 'blob',
    timeout: 60000,
    showErrorMessage: false
  })
}
