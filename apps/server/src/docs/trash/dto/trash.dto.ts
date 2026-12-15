import { z } from 'zod';
import { pageQuerySchema } from '../../../common/utils/pagination.util.js';

/**
 * 回收站 DTO。
 *
 * 唯一事实源为 Zod schema；控制器用 ZodValidationPipe 校验，
 * Swagger 通过 zodToOpenApi 消费同一份定义。
 */

/** 回收站列表：page/size 复用公共分页 */
export const trashQuerySchema = pageQuerySchema;
export type TrashQueryDto = z.infer<typeof trashQuerySchema>;

/**
 * 彻底删除二次确认：输入空间名称。
 * 服务端与空间 name 精确比较（trim 后），不一致返回 409。
 */
export const confirmSpaceNameSchema = z.object({
  confirmName: z.string().trim().min(1, '请输入空间名称以确认'),
});
export type ConfirmSpaceNameDto = z.infer<typeof confirmSpaceNameSchema>;