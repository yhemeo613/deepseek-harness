import { z } from 'zod';
import { DOCS_MAX_UPLOAD_MB_LIMIT } from '../../../config/env.schema.js';

/**
 * 管理端 DTO（P3-418）。
 *
 * 功能开关存 Redis `docs:settings`，不落库；JSON 结构与
 * contracts 的 DocAdminSettings 保持一致。
 */
export const updateAdminSettingsSchema = z
  .object({
    historySearchEnabled: z.boolean().optional(),
    imageUploadEnabled: z.boolean().optional(),
    maxUploadMb: z
      .number()
      .int('上传上限必须为整数')
      .min(1, '上传上限至少 1MB')
      .max(DOCS_MAX_UPLOAD_MB_LIMIT, `上传上限不能超过 ${DOCS_MAX_UPLOAD_MB_LIMIT}MB`)
      .optional(),
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: '至少提供一项设置',
  });
export type UpdateAdminSettingsDto = z.infer<typeof updateAdminSettingsSchema>;

/** 孤儿 blob 清理：默认 dry-run，仅显式 false 才执行删除 */
export const cleanupOrphansSchema = z
  .object({
    dryRun: z.boolean().default(true),
  })
  // 允许空 body：缺省时按 dry-run 处理，避免误删
  .default({ dryRun: true });
export type CleanupOrphansDto = z.infer<typeof cleanupOrphansSchema>;