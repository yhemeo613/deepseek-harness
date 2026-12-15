import { z } from 'zod';
import { pageQuerySchema } from '../../common/utils/pagination.util.js';

/** 列表查询（管理员） */
export const listUsersQuerySchema = pageQuerySchema.extend({
  /** 邮箱/昵称模糊搜索 */
  q: z.string().min(1).max(50).optional(),
  role: z.enum(['USER', 'ADMIN']).optional(),
});
export type ListUsersQueryDto = z.infer<typeof listUsersQuerySchema>;

/** 更新用户：本人可改 name；email/role/isActive 仅管理员可改 */
export const updateUserSchema = z
  .object({
    email: z.email('邮箱格式不正确').max(255).optional(),
    name: z.string().min(1).max(50).optional(),
    role: z.enum(['USER', 'ADMIN']).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((dto) => Object.keys(dto).length > 0, { message: '至少提供一个更新字段' });
export type UpdateUserDto = z.infer<typeof updateUserSchema>;
