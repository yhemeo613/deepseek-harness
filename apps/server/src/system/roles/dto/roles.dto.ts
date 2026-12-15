import { z } from 'zod';
import { pageQuerySchema } from '../../../common/utils/pagination.util.js';

const statusEnum = z.enum(['ENABLED', 'DISABLED']);
const dataScopeEnum = z.enum(['ALL', 'ORG_AND_CHILDREN', 'ORG_ONLY', 'SELF', 'CUSTOM']);

export const roleCodeSchema = z
  .string()
  .min(2, '角色编码至少 2 位')
  .max(50)
  .regex(/^[a-z][a-z0-9_]*$/, '角色编码需小写字母开头，仅含小写字母、数字与下划线');

export const createRoleSchema = z.object({
  code: roleCodeSchema,
  name: z.string().min(1, '角色名不能为空').max(50),
  dataScope: dataScopeEnum.default('SELF'),
  status: statusEnum.default('ENABLED'),
  remark: z.string().max(200).optional(),
});
export type CreateRoleDto = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = z
  .object({
    code: roleCodeSchema.optional(),
    name: z.string().min(1).max(50).optional(),
    dataScope: dataScopeEnum.optional(),
    status: statusEnum.optional(),
    remark: z.string().max(200).optional(),
  })
  .refine((dto) => Object.keys(dto).length > 0, { message: '至少提供一个更新字段' });
export type UpdateRoleDto = z.infer<typeof updateRoleSchema>;

export const listRolesQuerySchema = pageQuerySchema.extend({
  q: z.string().min(1).max(50).optional(),
  status: statusEnum.optional(),
});
export type ListRolesQueryDto = z.infer<typeof listRolesQuerySchema>;

const idArray = z.array(z.string().min(1).max(64)).max(500);

export const assignPermissionsSchema = z.object({
  permissionIds: idArray,
});
export type AssignPermissionsDto = z.infer<typeof assignPermissionsSchema>;

export const assignRoleUsersSchema = z.object({
  userIds: idArray,
});
export type AssignRoleUsersDto = z.infer<typeof assignRoleUsersSchema>;