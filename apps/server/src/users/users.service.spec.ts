import { describe, expect, it, jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import { UsersService } from './users.service.js';

function buildService(overrides?: {
  prisma?: Record<string, unknown>;
  redis?: Record<string, unknown>;
}) {
  const cache = new Map<string, string>();

  const prisma = {
    user: {
      findUnique: jest.fn(async ({ where }: { where: { id?: string } }) => {
        if (where.id === 'u-1') {
          return {
            id: 'u-1',
            email: 'alice@test.com',
            passwordHash: '$2a$10$fakehash',
            name: 'Alice',
            role: 'USER',
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
        }
        return null;
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({
        id: where.id,
        email: 'alice@test.com',
        passwordHash: '$2a$10$fakehash',
        name: (data.name as string) ?? 'Alice',
        role: 'USER',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      delete: jest.fn(async () => undefined),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
    },
    $transaction: jest.fn(async (ops: unknown[]) => Promise.all(ops as Promise<never>[])),
    ...overrides?.prisma,
  };

  const redis = {
    get: jest.fn(async (key: string) => cache.get(key) ?? null),
    set: jest.fn(async (key: string, value: string) => {
      cache.set(key, value);
    }),
    del: jest.fn(async (key: string) => {
      cache.delete(key);
    }),
    ...overrides?.redis,
  };

  const service = new UsersService(prisma as never, redis as never);
  return { service, prisma, redis, cache };
}

describe('UsersService', () => {
  it('findById：缓存未命中 → 回源并写缓存', async () => {
    const { service, redis, cache } = buildService();
    const user = await service.findById('u-1');

    expect(user.id).toBe('u-1');
    expect(user.email).toBe('alice@test.com');
    expect(redis.set).toHaveBeenCalled();
    const setCalls = (redis.set as unknown as jest.Mock).mock.calls[0];
    expect(setCalls[0]).toBe('cache:user:u-1');
    expect(setCalls[2]).toBe(60);
    expect(cache.size).toBe(1);
    expect(JSON.stringify(user)).not.toContain('passwordHash');
  });

  it('findById：缓存命中 → 不再访问数据库', async () => {
    const { service, prisma } = buildService();
    await service.findById('u-1'); // 预热缓存
    const callsAfterFirst = prisma.user.findUnique.mock.calls.length;

    const cached = await service.findById('u-1');
    expect(cached.email).toBe('alice@test.com');
    // 第二次命中缓存，不应新增任何 DB 调用
    expect(prisma.user.findUnique.mock.calls.length).toBe(callsAfterFirst);
  });

  it('findById：用户不存在 → 404', async () => {
    const { service } = buildService();
    await expect(service.findById('missing')).rejects.toThrow(NotFoundException);
  });

  it('update：非管理员改他人 → 404（隐藏存在性）', async () => {
    const { service } = buildService();
    await expect(
      service.update(
        'u-2',
        { name: 'Hacker' },
        { id: 'u-1', role: 'USER' },
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('update：本人改名 → 成功并失效缓存', async () => {
    const { service, cache } = buildService();
    await service.findById('u-1'); // 预热缓存
    const updated = await service.update(
      'u-1',
      { name: 'Alice2' },
      { id: 'u-1', role: 'USER' },
    );
    expect(updated.name).toBe('Alice2');
    expect(cache.size).toBe(0); // 写后失效
  });

  it('update：普通用户试图改特权字段 → 拒绝', async () => {
    const { service } = buildService();
    await expect(
      service.update(
        'u-1',
        { isActive: false },
        { id: 'u-1', role: 'USER' },
      ),
    ).rejects.toThrow(NotFoundException);
  });
});
