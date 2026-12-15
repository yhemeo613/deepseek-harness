import { envSchema } from './env.schema.js';

describe('envSchema', () => {
  const validEnv = {
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/db',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
  };

  it('合法配置 → 解析成功并应用默认值', () => {
    const parsed = envSchema.parse(validEnv);
    expect(parsed.NODE_ENV).toBe('development');
    expect(parsed.PORT).toBe(3000);
    expect(parsed.JWT_ACCESS_TTL_SEC).toBe(900);
    expect(parsed.LOG_LEVEL).toBe('info');
    expect(parsed.SWAGGER_ENABLED).toBe(true);
  });

  it('字符串数字与布尔被正确 coerce', () => {
    const parsed = envSchema.parse({
      ...validEnv,
      PORT: '8080',
      LOG_PRETTY: 'true',
      JWT_ACCESS_TTL_SEC: '600',
    });
    expect(parsed.PORT).toBe(8080);
    expect(parsed.LOG_PRETTY).toBe(true);
    expect(parsed.JWT_ACCESS_TTL_SEC).toBe(600);
  });

  it('缺失必填变量 → 校验失败', () => {
    const result = envSchema.safeParse({ NODE_ENV: 'development' });
    expect(result.success).toBe(false);
    if (!result.success) {
      const paths = result.error.issues.map((i) => i.path.join('.'));
      expect(paths).toContain('DATABASE_URL');
      expect(paths).toContain('REDIS_URL');
    }
  });

  it('生产环境双密钥相同 → 校验失败', () => {
    const result = envSchema.safeParse({
      ...validEnv,
      NODE_ENV: 'production',
      JWT_REFRESH_SECRET: validEnv.JWT_ACCESS_SECRET,
    });
    expect(result.success).toBe(false);
  });

  it('非法 URL → 校验失败', () => {
    const result = envSchema.safeParse({
      ...validEnv,
      DATABASE_URL: 'not-a-url',
    });
    expect(result.success).toBe(false);
  });
});
