import { z } from 'zod';
import { pageQuerySchema } from '../../../common/utils/pagination.util.js';

export const commentAnchorSchema = z.object({
  blockIndex: z.number().int().min(0),
  quote: z.string().max(500).optional(),
});

export const createCommentSchema = z.object({
  content: z.string().trim().min(1, '评论不能为空').max(5000),
  parentId: z.string().min(1).max(64).optional(),
  versionNo: z.number().int().min(1).optional(),
  anchor: commentAnchorSchema.nullable().optional(),
});
export type CreateCommentDto = z.infer<typeof createCommentSchema>;

export const updateCommentSchema = z
  .object({
    content: z.string().trim().min(1).max(5000).optional(),
    resolved: z.boolean().optional(),
  })
  .refine((dto) => dto.content !== undefined || dto.resolved !== undefined, {
    message: '至少提供 content 或 resolved',
  });
export type UpdateCommentDto = z.infer<typeof updateCommentSchema>;

export const commentListQuerySchema = pageQuerySchema;
export type CommentListQueryDto = z.infer<typeof commentListQuerySchema>;

export const subscriptionTargetSchema = z.enum(['SPACE', 'DOCUMENT']);

export const upsertSubscriptionSchema = z.object({
  targetType: subscriptionTargetSchema,
  targetId: z.string().min(1).max(64),
});
export type UpsertSubscriptionDto = z.infer<typeof upsertSubscriptionSchema>;

export const subscriptionStatusQuerySchema = z.object({
  targetType: subscriptionTargetSchema,
  targetId: z.string().min(1).max(64),
});
export type SubscriptionStatusQueryDto = z.infer<typeof subscriptionStatusQuerySchema>;

export const notificationQuerySchema = pageQuerySchema.extend({
  unreadOnly: z.stringbool().default(false),
});
export type NotificationQueryDto = z.infer<typeof notificationQuerySchema>;