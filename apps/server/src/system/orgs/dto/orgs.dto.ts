import { z } from 'zod';

const statusEnum = z.enum(['ENABLED', 'DISABLED']);

/** 部门编码：大写字母/数字/中划线 */
const orgCode = z
  .string()
  .min(2, '编码至少 2 位')
  .max(50)
  .regex(/^[A-Z][A-Z0-9-]*$/, '编码需以大写字母开头，仅含大写字母、数字与中划线');

export const createOrgSchema = z.object({
  name: z.string().min(1, '名称不能为空').max(50),
  code: orgCode,
  parentId: z.string().min(1).max(64).nullable().optional(),
  sort: z.coerce.number().int().min(0).max(9999).default(0),
  status: statusEnum.default('ENABLED'),
});
export type CreateOrgDto = z.infer<typeof createOrgSchema>;

export const updateOrgSchema = z
  .object({
    name: z.string().min(1).max(50).optional(),
    code: orgCode.optional(),
    parentId: z.string().min(1).max(64).nullable().optional(),
    sort: z.coerce.number().int().min(0).max(9999).optional(),
    status: statusEnum.optional(),
  })
  .refine((dto) => Object.keys(dto).length > 0, { message: '至少提供一个更新字段' });
export type UpdateOrgDto = z.infer<typeof updateOrgSchema>;