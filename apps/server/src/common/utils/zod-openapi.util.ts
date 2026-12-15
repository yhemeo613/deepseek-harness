import { z } from 'zod';

/**
 * zod schema → OpenAPI 3.0 JSON Schema。
 * zod v4 内置 z.toJSONSchema，无需第三方转换包；
 * Swagger 的 @ApiBody / @ApiResponse 直接消费其输出。
 */
export function zodToOpenApi(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, { target: 'openapi-3.0' }) as Record<string, unknown>;
}
