import { z } from 'zod';
import { pageQuerySchema } from '../../../common/utils/pagination.util.js';

/**
 * 审计日志查询。
 * 时间范围使用 ISO 字符串，服务层转 Date。
 */
export const listLogsQuerySchema = pageQuerySchema.extend({
  module: z.string().min(1).max(50).optional(),
  action: z.string().min(1).max(50).optional(),
  actorId: z.string().min(1).max(64).optional(),
  targetType: z.string().min(1).max(50).optional(),
  targetId: z.string().min(1).max(64).optional(),
  success: z.stringbool().optional(),
  /** ISO 时间，含边界 */
  from: z.string().min(10).max(40).optional(),
  to: z.string().min(10).max(40).optional(),
});
export type ListLogsQueryDto = z.infer<typeof listLogsQuerySchema>;