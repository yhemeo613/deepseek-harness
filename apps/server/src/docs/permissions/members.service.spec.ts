import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { MembersService } from './members.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthUser } from '../../auth/auth.types.js';

const admin: AuthUser = { id: 'admin1', email: 'admin@example.com', role: 'ADMIN' };
const normal: AuthUser = { id: 'u1', email: 'u1@example.com', role: 'USER' };

function buildPrisma() {
  const prisma = {
    docSpace: { findFirst: jest.fn(async () => ({ id: 's1', ownerId: 'owner1' })) },
    docSpaceMember: {
      findUnique: jest.fn(async () => null),
      findMany: jest.fn(async () => []),
      upsert: jest.fn(async ({ create }: { create: Record<string, unknown> }) => ({
        ...create,
        createdAt: new Date(),
      })),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        userId: 'u2',
        ...data,
      })),
      delete: jest.fn(async () => ({})),
      count: jest.fn(async () => 0),
    },
    user: {
      findFirst: jest.fn(async () => ({ id: 'u2', email: 'u2@example.com', name: 'U2' })),
    },
  };
  return prisma;
}

describe('MembersService', () => {
  let prisma: ReturnType<typeof buildPrisma>;
  let service: MembersService;

  beforeEach(() => {
    prisma = buildPrisma();
    service = new MembersService(prisma as unknown as PrismaService);
  });

  it('非空间 OWNER 管理成员 → 403', async () => {
    await expect(service.list('s1', normal)).rejects.toMatchObject({
      response: { code: 'DOCS_403_SPACE_ACCESS' },
    });
  });

  it('降级最后一个 OWNER → 409 LAST_OWNER', async () => {
    prisma.docSpaceMember.findUnique.mockResolvedValue({ role: 'OWNER' } as never);
    prisma.docSpaceMember.count.mockResolvedValue(0 as never);

    await expect(
      service.update('s1', 'owner1', { role: 'VIEWER' }, admin),
    ).rejects.toMatchObject({
      response: { code: 'DOCS_409_LAST_OWNER' },
    });
  });

  it('添加成员：写入指定角色并返回用户信息', async () => {
    const result = await service.upsert('s1', { userId: 'u2', role: 'EDITOR' }, admin);

    expect(prisma.docSpaceMember.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { spaceId_userId: { spaceId: 's1', userId: 'u2' } },
        create: expect.objectContaining({ role: 'EDITOR' }),
      }),
    );
    expect(result.user.email).toBe('u2@example.com');
  });
});