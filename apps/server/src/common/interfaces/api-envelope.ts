/**
 * 统一响应包络 —— 所有成功与失败响应共用同一结构，前端只处理一种形状。
 */
export interface ApiEnvelope<T = unknown> {
  /** 业务码：0 成功；失败时与 HTTP 状态码一致 */
  code: number;
  /** 文档平台等模块的业务错误码，如 DOCS_409_VERSION_CONFLICT */
  errorCode?: string | null;
  message: string;
  data: T;
  /** 失败时的明细（校验 issues、依赖健康状态等），成功时为 null */
  errors: unknown[] | Record<string, unknown> | null;
  /** 请求链路 ID（pino-http 生成，与日志关联） */
  requestId: string | null;
  timestamp: string;
}
