import { z } from 'zod';
import { pageQuerySchema } from '../../../common/utils/pagination.util.js';

/** 全文检索：标题 + 正文 + 历史版本 */
export const searchQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().min(1, '搜索词不能为空').max(200),
  spaceId: z.string().min(1).max(64).optional(),
  ext: z.string().min(1).max(20).optional(),
  includeHistory: z.stringbool().default(true),
});
export type SearchQueryDto = z.infer<typeof searchQuerySchema>;

/** 索引重放：可选限定空间 */
export const reindexSchema = z.object({
  spaceId: z.string().min(1).max(64).optional(),
});
export type ReindexDto = z.infer<typeof reindexSchema>;