import request from '@/utils/http'
import type { DocReview } from '@harness/contracts'

/** 评审流业务错误码（后端 ApiEnvelope.errorCode） */
export const DOCS_REVIEW_ERROR_CODES = {
  PENDING: 'DOCS_409_REVIEW_PENDING',
  STATUS: 'DOCS_409_REVIEW_STATUS'
} as const

export interface CreateDocReviewPayload {
  /** 缺省时后端使用文档当前版本 */
  versionId?: string
  comment?: string
}

export interface ConcludeDocReviewPayload {
  comment?: string
}

/** 文档评审记录（按提交时间倒序） */
export function fetchGetDocReviews(documentId: string) {
  return request.get<DocReview[]>({
    url: `/docs/documents/${documentId}/reviews`
  })
}

/** 提交版本评审 */
export function fetchSubmitDocReview(
  documentId: string,
  payload: CreateDocReviewPayload = {},
  options?: { silent?: boolean }
) {
  return request.post<DocReview>({
    url: `/docs/documents/${documentId}/reviews`,
    data: payload,
    showErrorMessage: options?.silent !== true
  })
}

/** 评审通过 */
export function fetchApproveDocReview(
  reviewId: string,
  payload: ConcludeDocReviewPayload = {},
  options?: { silent?: boolean }
) {
  return request.post<DocReview>({
    url: `/docs/reviews/${reviewId}/approve`,
    data: payload,
    showErrorMessage: options?.silent !== true
  })
}

/** 评审驳回（意见必填） */
export function fetchRejectDocReview(
  reviewId: string,
  payload: Required<ConcludeDocReviewPayload>,
  options?: { silent?: boolean }
) {
  return request.post<DocReview>({
    url: `/docs/reviews/${reviewId}/reject`,
    data: payload,
    showErrorMessage: options?.silent !== true
  })
}
