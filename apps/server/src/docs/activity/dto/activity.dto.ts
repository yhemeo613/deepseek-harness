import { z } from 'zod';
import { pageQuerySchema } from '../../../common/utils/pagination.util.js';

/** 变更流动作，与 Prisma DocActivityAction 对齐 */
export const DOC_ACTIVITY_ACTIONS = [
  'CREATE',
  'UPDATE',
  'DELETE',
  'RESTORE',
  'MOVE',
  'RENAME',
  'PURGE',
] as const;

export const activityQuerySchema = pageQuerySchema.extend({
  actorId: z.string().min(1).max(64).optional(),
  action: z.enum(DOC_ACTIVITY_ACTIONS).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
export type ActivityQueryDto = z.infer<typeof activityQuerySchema>;

export const documentActivityQuerySchema = pageQuerySchema;
export type DocumentActivityQueryDto = z.infer<typeof documentActivityQuerySchema>;