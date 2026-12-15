import { z } from 'zod';

export const permissionTypeSchema = z.enum(['DIRECTORY', 'MENU', 'BUTTON', 'API']);
const statusEnum = z.enum(['ENABLED', 'DISABLED']);

/** 权限码：<模块>:<资源>:<动作> */
export const permissionCodeSchema = z
  .string()
  .min(2, '权限码至少 2 位')
  .max(100)
  .regex(
    /^[a-z][a-z0-9-]*(:[a-z][a-z0-9-]*)*$/,
    '权限码需小写，段间用冒号分隔，如 system:user:create',
  );

const nodeFields = {
  parentId: z.string().min(1).max(64).nullable().optional(),
  type: permissionTypeSchema,
  name: z.string().min(1, '名称不能为空').max(50),
  code: permissionCodeSchema.nullable().optional(),
  path: z.string().max(200).nullable().optional(),
  component: z.string().max(200).nullable().optional(),
  icon: z.string().max(50).nullable().optional(),
  sort: z.coerce.number().int().min(0).max(9999).default(0),
  visible: z.boolean().default(true),
  status: statusEnum.default('ENABLED'),
};

/** 按钮与接口必须带权限码；目录/页面可空 */
function requireCodeForLeaf(
  dto: { type?: string; code?: string | null },
  ctx: z.RefinementCtx,
): void {
  if ((dto.type === 'BUTTON' || dto.type === 'API') && !dto.code) {
    ctx.addIssue({
      code: 'custom',
      path: ['code'],
      message: '按钮与接口节点必须提供权限码',
    });
  }
}

export const createMenuSchema = z.object(nodeFields).superRefine(requireCodeForLeaf);
export type CreateMenuDto = z.infer<typeof createMenuSchema>;

export const updateMenuSchema = z
  .object({
    parentId: nodeFields.parentId,
    type: permissionTypeSchema.optional(),
    name: z.string().min(1).max(50).optional(),
    code: permissionCodeSchema.nullable().optional(),
    path: z.string().max(200).nullable().optional(),
    component: z.string().max(200).nullable().optional(),
    icon: z.string().max(50).nullable().optional(),
    sort: z.coerce.number().int().min(0).max(9999).optional(),
    visible: z.boolean().optional(),
    status: statusEnum.optional(),
  })
  .refine((dto) => Object.keys(dto).length > 0, { message: '至少提供一个更新字段' })
  .superRefine(requireCodeForLeaf);
export type UpdateMenuDto = z.infer<typeof updateMenuSchema>;