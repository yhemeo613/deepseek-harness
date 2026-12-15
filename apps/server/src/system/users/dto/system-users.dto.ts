import { z } from 'zod';
import { pageQuerySchema } from '../../../common/utils/pagination.util.js';

export const passwordSchema = z
  .string()
  .min(8, '密码至少 8 位')
  .max(72, '密码最多 72 位')
  .regex(/[A-Za-z]/, '密码需包含字母')
  .regex(/[0-9]/, '密码需包含数字');

export const usernameSchema = z
  .string()
  .min(3, '用户名至少 3 位')
  .max(50)
  .regex(/^[a-zA-Z][a-zA-Z0-9_]*$/, '用户名需字母开头，仅含字母、数字与下划线');

const idArray = z.array(z.string().min(1).max(64)).max(200);

export const listSystemUsersQuerySchema = pageQuerySchema.extend({
  q: z.string().min(1).max(50).optional(),
  orgId: z.string().min(1).max(64).optional(),
  isActive: z.stringbool().optional(),
});
export type ListSystemUsersQueryDto = z.infer<typeof listSystemUsersQuerySchema>;

export const createSystemUserSchema = z.object({
  username: usernameSchema.optional(),
  email: z.email('邮箱格式不正确').max(255),
  password: passwordSchema,
  name: z.string().min(1).max(50).optional(),
  orgId: z.string().min(1).max(64).nullable().optional(),
  roleIds: idArray.optional(),
});
export type CreateSystemUserDto = z.infer<typeof createSystemUserSchema>;

export const updateSystemUserSchema = z
  .object({
    email: z.email('邮箱格式不正确').max(255).optional(),
    name: z.string().min(1).max(50).nullable().optional(),
    orgId: z.string().min(1).max(64).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((dto) => Object.keys(dto).length > 0, { message: '至少提供一个更新字段' });
export type UpdateSystemUserDto = z.infer<typeof updateSystemUserSchema>;

export const assignUserRolesSchema = z.object({
  roleIds: idArray,
});
export type AssignUserRolesDto = z.infer<typeof assignUserRolesSchema>;

export const updateUserStatusSchema = z.object({
  isActive: z.boolean(),
});
export type UpdateUserStatusDto = z.infer<typeof updateUserStatusSchema>;

export const resetPasswordSchema = z.object({
  newPassword: passwordSchema,
});
export type ResetPasswordDto = z.infer<typeof resetPasswordSchema>;