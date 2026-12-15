import type { ConfigModuleOptions } from '@nestjs/config';
import { envSchema } from './env.schema.js';

/**
 * @nestjs/config 的启动校验钩子：
 * - 校验失败 → 抛错终止启动（fail-fast，列出全部问题）
 * - 校验通过 → 返回解析后的 Env（Coerce/Default 已生效），
 *   供 ConfigService<Env, true> 做全量类型推导（get(key, { infer: true })）
 */
export const envValidationOptions: ConfigModuleOptions['validate'] = (rawConfig) => {
  const parsed = envSchema.safeParse(rawConfig);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`环境变量校验失败，请检查 .env：\n${detail}`);
  }
  return parsed.data;
};
