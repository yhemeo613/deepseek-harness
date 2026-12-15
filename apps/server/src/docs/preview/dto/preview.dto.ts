import { z } from 'zod';

/** 预览：缺省 versionId 时读取当前版本。 */
export const previewQuerySchema = z.object({
  versionId: z.string().min(1).optional(),
});
export type PreviewQueryDto = z.infer<typeof previewQuerySchema>;