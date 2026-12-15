import { z } from 'zod';

/** 版本对比：from/to 均缺省时为「上一版 → 当前版」。 */
export const compareQuerySchema = z.object({
  from: z.string().min(1).optional(),
  to: z.string().min(1).optional(),
});
export type CompareQueryDto = z.infer<typeof compareQuerySchema>;