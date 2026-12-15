import { z } from 'zod';
import { pageQuerySchema } from '../../../common/utils/pagination.util.js';

/** 文档标题：禁止路径分隔符与控制字符 */
const documentNameSchema = z
  .string()
  .trim()
  .min(1, '标题不能为空')
  .max(255)
  .refine(
    (value) =>
      !/[/\\:*?"<>|]/.test(value) &&
      ![...value].some((char) => char.charCodeAt(0) < 32),
    { message: '标题不能包含 / \\ : * ? " < > | 或控制字符' },
  );

/** 新建原生富文本文档 */
export const createDocumentSchema = z.object({
  folderId: z.string().min(1).nullable().optional(),
  name: documentNameSchema,
  content: z.string().max(10_000_000).default(''),
  message: z.string().max(1000).optional(),
});
export type CreateDocumentDto = z.infer<typeof createDocumentSchema>;

/** 保存新版本：baseVersionId 为乐观锁 */
export const saveVersionSchema = z.object({
  baseVersionId: z.string().min(1),
  content: z.string().max(10_000_000),
  message: z.string().max(1000).optional(),
});
export type SaveVersionDto = z.infer<typeof saveVersionSchema>;

/** multipart 文本字段：空串等价于未传（表单常把未选项拼成空值） */
const emptyAsUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/** 上传文件作为新文档：multipart 文本字段（file 由 FileInterceptor 解析） */
export const uploadDocumentSchema = z.object({
  folderId: z.preprocess(emptyAsUndefined, z.string().min(1).optional()),
  name: z.preprocess(emptyAsUndefined, documentNameSchema.optional()),
  message: z.preprocess(emptyAsUndefined, z.string().max(1000).optional()),
});
export type UploadDocumentDto = z.infer<typeof uploadDocumentSchema>;

/** 上传文件作为新版本：baseVersionId 为乐观锁（file 由 FileInterceptor 解析） */
export const uploadVersionSchema = z.object({
  baseVersionId: z.string().min(1),
  message: z.preprocess(emptyAsUndefined, z.string().max(1000).optional()),
});
export type UploadVersionDto = z.infer<typeof uploadVersionSchema>;

/** 重命名 / 移动 */
export const updateDocumentSchema = z
  .object({
    name: documentNameSchema.optional(),
    folderId: z.string().min(1).nullable().optional(),
  })
  .refine((value) => value.name !== undefined || value.folderId !== undefined, {
    message: '至少提供 name 或 folderId',
  });
export type UpdateDocumentDto = z.infer<typeof updateDocumentSchema>;

/** 空间内文档列表 */
export const listDocumentsQuerySchema = pageQuerySchema.extend({
  folderId: z.string().min(1).optional(),
  q: z.string().trim().max(200).optional(),
});
export type ListDocumentsQueryDto = z.infer<typeof listDocumentsQuerySchema>;

/** 文档详情：可选读取指定历史版本正文 */
export const documentDetailQuerySchema = z.object({
  versionId: z.string().min(1).optional(),
});
export type DocumentDetailQueryDto = z.infer<typeof documentDetailQuerySchema>;

/** 版本列表分页 */
export const listVersionsQuerySchema = pageQuerySchema;
export type ListVersionsQueryDto = z.infer<typeof listVersionsQuerySchema>;

/** 恢复历史版本：同样要求 baseVersionId 乐观锁 */
export const restoreVersionSchema = z.object({
  baseVersionId: z.string().min(1),
  versionId: z.string().min(1),
  message: z.string().max(1000).optional(),
});
export type RestoreVersionDto = z.infer<typeof restoreVersionSchema>;