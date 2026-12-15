import { z } from 'zod';

/** 单文件上传上限（MB）默认值：与 PRD 的内存缓冲上传约定一致 */
export const DOCS_MAX_UPLOAD_MB_DEFAULT = 50;
/** 单文件上传上限（MB）硬上限，避免误配置把进程内存打满 */
export const DOCS_MAX_UPLOAD_MB_LIMIT = 200;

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

    /** 文档平台 blob 存储驱动：本地磁盘或 S3 兼容服务（MinIO/OSS/COS） */
    DOCS_STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    /** 本地驱动根目录，blob 落在 <DOCS_DATA_DIR>/blobs/<sha 前2位>/<sha> */
    DOCS_DATA_DIR: z.string().min(1).default('./data/docs'),
    /**
     * 单文件上传上限（MB，1-200）：当前用内存缓冲接收 multipart，
     * 生产环境如需更大文件应改为流式落盘后再校验。
     */
    DOCS_MAX_UPLOAD_MB: z.coerce
      .number()
      .int()
      .min(1)
      .max(DOCS_MAX_UPLOAD_MB_LIMIT)
      .default(DOCS_MAX_UPLOAD_MB_DEFAULT),

    /**
     * 对比导出 PDF 使用的中文字体路径（P3-417）。
     * 缺省按平台推断：Windows 用微软雅黑，Linux 用 Noto Sans CJK；
     * 字体缺失时导出接口返回 503 DOCS_503_PDF_FONT，不阻塞服务启动。
     */
    DOCS_PDF_FONT_PATH: z.string().min(1).optional(),

    /** S3 兼容存储配置：driver=s3 时由 StorageModule 工厂校验必填项 */
    S3_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_BUCKET: z.string().min(1).optional(),
    S3_ACCESS_KEY: z.string().min(1).optional(),
    S3_SECRET_KEY: z.string().min(1).optional(),
    /** MinIO 必须 true；云厂商 OSS/COS 视兼容模式 */
    S3_FORCE_PATH_STYLE: z.stringbool().default(true),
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
