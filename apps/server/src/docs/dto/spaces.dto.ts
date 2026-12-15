import { z } from 'zod';

/**
 * 空间与目录树共享 DTO。
 *
 * 唯一事实源为 Zod schema；控制器通过 ZodValidationPipe 校验，
 * Swagger 通过 zodToOpenApi 消费同一份定义。
 */

/** 空间可见性（与 Prisma DocSpaceVisibility 保持一致） */
export const spaceVisibilitySchema = z.enum(['INTERNAL', 'PRIVATE']);

/** 空间状态（与 Prisma DocSpaceStatus 保持一致） */
export const spaceStatusSchema = z.enum(['ACTIVE', 'DISABLED']);

/** Slug：小写字母/数字开头，仅小写字母、数字、连字符，长度 2-50 */
export const spaceSlugSchema = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9-]{1,49}$/,
    'slug 需以小写字母或数字开头，仅包含小写字母、数字与连字符，长度 2-50',
  );

export const createSpaceSchema = z.object({
  name: z.string().trim().min(1, '空间名称不能为空').max(100),
  slug: spaceSlugSchema,
  description: z.string().max(500).nullable().optional(),
  visibility: spaceVisibilitySchema.default('INTERNAL'),
});
export type CreateSpaceDto = z.infer<typeof createSpaceSchema>;

/** 更新空间：只允许改名称/描述/可见性/状态，slug 不可修改 */
export const updateSpaceSchema = z
  .object({
    name: z.string().trim().min(1, '空间名称不能为空').max(100).optional(),
    description: z.string().max(500).nullable().optional(),
    visibility: spaceVisibilitySchema.optional(),
    status: spaceStatusSchema.optional(),
  })
  .refine((dto) => Object.keys(dto).length > 0, { message: '至少提供一个更新字段' });
export type UpdateSpaceDto = z.infer<typeof updateSpaceSchema>;

export const createFolderSchema = z.object({
  name: z.string().trim().min(1, '目录名称不能为空').max(255),
  parentId: z.string().min(1).max(64).nullable().optional(),
  sort: z.coerce.number().int().min(0).max(9999).optional(),
});
export type CreateFolderDto = z.infer<typeof createFolderSchema>;

/** 更新目录：重命名和/或移动 */
export const updateFolderSchema = z
  .object({
    name: z.string().trim().min(1, '目录名称不能为空').max(255).optional(),
    parentId: z.string().min(1).max(64).nullable().optional(),
  })
  .refine((dto) => Object.keys(dto).length > 0, { message: '至少提供一个更新字段' });
export type UpdateFolderDto = z.infer<typeof updateFolderSchema>;

/** 目录列表 / 树查询：parentId、folderId 为空表示根层 */
export const listFoldersQuerySchema = z.object({
  parentId: z.string().min(1).max(64).optional(),
});
export type ListFoldersQueryDto = z.infer<typeof listFoldersQuerySchema>;

export const treeQuerySchema = z.object({
  folderId: z.string().min(1).max(64).optional(),
});
export type TreeQueryDto = z.infer<typeof treeQuerySchema>;