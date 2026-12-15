import { describe, expect, it } from '@jest/globals';
import { AuditContext } from './audit.context.js';
import { REDACTED, sanitize } from './sanitize.js';

describe('AuditContext', () => {
  it('上下文外的 current 为 undefined，set 静默忽略', () => {
    expect(AuditContext.current()).toBeUndefined();
    expect(() => AuditContext.set({ targetId: 'x' })).not.toThrow();
    expect(AuditContext.actorId()).toBeUndefined();
  });

  it('run 内可读取并增量补充字段', async () => {
    const seen = await AuditContext.run({ module: 'system:user', actorId: 'u1' }, async () => {
      AuditContext.set({ targetId: 'target-1', after: { id: 'target-1' } });
      return AuditContext.current();
    });

    expect(seen?.module).toBe('system:user');
    expect(seen?.targetId).toBe('target-1');
    expect(seen?.after).toEqual({ id: 'target-1' });
    expect(AuditContext.actorId()).toBeUndefined();
  });

  it('并发上下文互不串扰', async () => {
    const [a, b] = await Promise.all([
      AuditContext.run({ actorId: 'A' }, async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return AuditContext.actorId();
      }),
      AuditContext.run({ actorId: 'B' }, async () => AuditContext.actorId()),
    ]);
    expect(a).toBe('A');
    expect(b).toBe('B');
  });
});

describe('sanitize', () => {
  it('敏感字段脱敏，普通字段保留', () => {
    const result = sanitize({
      email: 'a@b.com',
      password: 'plain',
      newPassword: 'plain',
      passwordHash: 'hash',
      refreshToken: 'token',
      nested: { authorization: 'Bearer x', name: 'Alice' },
    }) as Record<string, unknown>;

    expect(result.email).toBe('a@b.com');
    expect(result.password).toBe(REDACTED);
    expect(result.newPassword).toBe(REDACTED);
    expect(result.passwordHash).toBe(REDACTED);
    expect(result.refreshToken).toBe(REDACTED);
    expect((result.nested as Record<string, unknown>).authorization).toBe(REDACTED);
    expect((result.nested as Record<string, unknown>).name).toBe('Alice');
  });

  it('数组逐项脱敏', () => {
    const result = sanitize([{ password: 'x' }, { email: 'y' }]) as Array<Record<string, unknown>>;
    expect(result[0].password).toBe(REDACTED);
    expect(result[1].email).toBe('y');
  });

  it('超长字符串截断', () => {
    const long = 'a'.repeat(2500);
    const result = sanitize(long) as string;
    expect(result.endsWith('[TRUNCATED]')).toBe(true);
    expect(result.length).toBeLessThan(long.length);
  });

  it('原始对象不被修改', () => {
    const input = { password: 'plain' };
    sanitize(input);
    expect(input.password).toBe('plain');
  });
});