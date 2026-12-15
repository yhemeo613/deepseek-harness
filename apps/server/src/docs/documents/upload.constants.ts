/** 文件上传（作为文档 / 新版本）的公共约定：扩展名白名单与内存上传上限。 */

import {
  DOCS_MAX_UPLOAD_MB_DEFAULT,
  DOCS_MAX_UPLOAD_MB_LIMIT,
} from '../../config/env.schema.js';

/** 允许作为文档上传的扩展名（小写，不含点）。 */
export const DOCS_UPLOAD_EXTS = ['docx', 'pdf', 'xlsx', 'pptx', 'md', 'txt', 'html'] as const;

export type DocsUploadExt = (typeof DOCS_UPLOAD_EXTS)[number];

const DOCS_UPLOAD_EXT_SET = new Set<string>(DOCS_UPLOAD_EXTS);

export function isDocsUploadExt(ext: string): ext is DocsUploadExt {
  return DOCS_UPLOAD_EXT_SET.has(ext);
}

/**
 * 单文件上传上限（字节）：每次读取 DOCS_MAX_UPLOAD_MB。
 *
 * 做成函数而非模块级常量：控制器装饰器在模块导入阶段求值，此时
 * ConfigModule 还没把 .env 回写进 process.env；multer 2.4+ 的
 * `limits` 支持按请求求值的函数，正好能拿到校验后的配置。
 */
export function docsUploadLimitBytes(): number {
  const raw = Number(process.env.DOCS_MAX_UPLOAD_MB);
  const mb =
    Number.isFinite(raw) && raw >= 1
      ? Math.min(raw, DOCS_MAX_UPLOAD_MB_LIMIT)
      : DOCS_MAX_UPLOAD_MB_DEFAULT;
  return Math.floor(mb * 1024 * 1024);
}