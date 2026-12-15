import { Prisma } from '../../generated/prisma/client.js';

/**
 * 文档平台统一业务错误码。
 *
 * HTTP 状态由 Nest 异常类型决定（404/403/409），body 额外携带业务码，
 * 例如 409 + `DOCS_409_SLUG_EXISTS`。P3-409 接入 docs:* 权限码后沿用同一套码值。
 */
export const DOCS_ERROR_CODES = {
  SPACE_NOT_FOUND: 'DOCS_404_SPACE_NOT_FOUND',
  SPACE_ACCESS_DENIED: 'DOCS_403_SPACE_ACCESS',
  SPACE_DISABLED: 'DOCS_403_SPACE_DISABLED',
  SLUG_EXISTS: 'DOCS_409_SLUG_EXISTS',
  FOLDER_NOT_FOUND: 'DOCS_404_FOLDER_NOT_FOUND',
  FOLDER_EXISTS: 'DOCS_409_FOLDER_EXISTS',
  FOLDER_NOT_EMPTY: 'DOCS_409_FOLDER_NOT_EMPTY',
  FOLDER_CYCLE: 'DOCS_409_FOLDER_CYCLE',
  FOLDER_PARENT_INVALID: 'DOCS_409_FOLDER_PARENT_INVALID',
} as const;

export type DocsErrorCode = (typeof DOCS_ERROR_CODES)[keyof typeof DOCS_ERROR_CODES];

/** Prisma 唯一约束冲突（P2002）；用于并发下兜底转 409 */
export function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}