import { z } from 'zod';

const reviewCommentSchema = z.string().trim().max(1000);

/** 提交评审：不传 versionId 时使用文档当前版本 */
export const createReviewSchema = z.object({
  versionId: z.string().min(1).optional(),
  comment: reviewCommentSchema.optional(),
});
export type CreateReviewDto = z.infer<typeof createReviewSchema>;

/** 评审通过：意见可选 */
export const approveReviewSchema = z.object({
  comment: reviewCommentSchema.optional(),
});
export type ApproveReviewDto = z.infer<typeof approveReviewSchema>;

/** 评审驳回：必须说明原因 */
export const rejectReviewSchema = z.object({
  comment: reviewCommentSchema.min(1, '驳回必须填写意见'),
});
export type RejectReviewDto = z.infer<typeof rejectReviewSchema>;