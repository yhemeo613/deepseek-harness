import { z } from 'zod';

/**
 * 环境变量 Zod Schema —— 启动即校验，缺失/非法直接 fail-fast。
 * zod v4 内置字符串格式 API（z.url / z.email）与 z.stringbool。
 */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    API_PREFIX: z.string().min(1).default('api'),

    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),

    JWT_ACCESS_SECRET: z.string().min(16, 'JWT_ACCESS_SECRET 至少 16 位'),
    JWT_ACCESS_TTL_SEC: z.coerce.number().int().positive().default(900),
    JWT_REFRESH_SECRET: z.string().min(16, 'JWT_REFRESH_SECRET 至少 16 位'),
    JWT_REFRESH_TTL_SEC: z.coerce.number().int().positive().default(604800),

    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),
    CORS_ORIGINS: z.string().default('*'),

    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    LOG_PRETTY: z.stringbool().default(false),

    /** 是否把读请求也写入操作审计（默认关闭，避免日志爆炸） */
    AUDIT_LOG_READS: z.stringbool().default(false),

    SWAGGER_ENABLED: z.stringbool().default(true),
    SWAGGER_PATH: z.string().min(1).default('docs'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_ACCESS_SECRET'],
          message: '生产环境 access/refresh 密钥必须不同',
        });
      }
      if (/change-?me|secret|password/i.test(env.JWT_ACCESS_SECRET + env.JWT_REFRESH_SECRET)) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_ACCESS_SECRET'],
          message: '生产环境禁止使用占位密钥',
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;
