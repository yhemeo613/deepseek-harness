import { z } from 'zod';
import { pageQuerySchema } from '../../common/utils/pagination.util.js';

/** 创建文章（作者 = 当前登录用户） */
export const createPostSchema = z.object({
  title: z.string().min(1, '标题不能为空').max(200),
  content: z.string().max(50000).optional(),
  published: z.boolean().default(false),
});
export type CreatePostDto = z.infer<typeof createPostSchema>;

/** 列表查询（公开） */
export const listPostsQuerySchema = pageQuerySchema.extend({
  authorId: z.string().min(1).max(64).optional(),
  published: z.stringbool().optional(),
});
export type ListPostsQueryDto = z.infer<typeof listPostsQuerySchema>;
