/** 审计落库前的敏感字段脱敏 */

const SENSITIVE_KEY = /pass(word|wd)?|secret|token|authorization|cookie/i;

export const REDACTED = '[REDACTED]';

/** 深拷贝并递归脱敏；数组、对象逐层处理，其余原样返回 */
export function sanitize(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 6) return '[DEPTH_LIMIT]';
  if (Array.isArray(value)) {
    return value.map((item) => sanitize(item, depth + 1));
  }
  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      result[key] = SENSITIVE_KEY.test(key) ? REDACTED : sanitize(item, depth + 1);
    }
    return result;
  }
  // 超长字符串截断，避免审计表膨胀
  if (typeof value === 'string' && value.length > 2000) {
    return `${value.slice(0, 2000)}…[TRUNCATED]`;
  }
  return value;
}