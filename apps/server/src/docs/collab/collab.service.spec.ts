import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CollabService } from './collab.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthUser } from '../../auth/auth.types.js';

const author: AuthUser = { id: 'u1', email: 'u1@example.com', role: 'USER' };
const other: AuthUser = { id: 'u2', email: 'u2@example.com', role: 'USER' };

const space = {
  id: 's1',
  ownerId: 'owner1',
  visibility: 'INTERNAL',
  status: 'ACTIVE',
  name: '产品文档',
  slug: 'product',
};

const document = { id: 'd1', spaceId: 's1', name: '登录改版', path: '需求/登录改版.html' };

function buildPrisma() {
  const prisma = {
    docSpace: { findFirst: jest.fn(async () => space) },
    docSpaceMember: { findUnique: jest.fn(async () => null) },
    docDocument: { findFirst: jest.fn(async () => document) },
    docComment: {
      findFirst: jest.fn(async () => null),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'c1',
        ...data,
        createdAt: new Date(),
      })),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'c1',
        ...data,
      })),
      delete: jest.fn(async () => ({})),
    },
    docSubscription: {
      findMany: jest.fn(async () => []),
      findUnique: jest.fn(async () => null),
      upsert: jest.fn(async ({ create }: { create: Record<string, unknown> }) => create),
      deleteMany: jest.fn(async () => ({ count: 1 })),
    },
    docNotification: {
      createMany: jest.fn(async () => ({ count: 1 })),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
      updateMany: jest.fn(async () => ({ count: 1 })),
      findFirst: jest.fn(async () => null),
    },
  };
  return prisma;
}

describe('CollabService', () => {
  let prisma: ReturnType<typeof buildPrisma>;
  let service: CollabService;

  beforeEach(() => {
    prisma = buildPrisma();
    service = new CollabService(prisma as unknown as PrismaService);
  });

  it('PRIVATE 空间非成员评论 → 403', async () => {
    prisma.docSpace.findFirst.mockResolvedValue({
      ...space,
      visibility: 'PRIVATE',
      ownerId: 'owner1',
    } as never);
    prisma.docSpaceMember.findUnique.mockResolvedValue(null as never);

    await expect(
      service.createComment('d1', { content: '越权评论' }, author),
    ).rejects.toMatchObject({ response: { code: 'DOCS_403_SPACE_ACCESS' } });
  });

  it('发表评论写入作者并通知订阅者', async () => {
    prisma.docSubscription.findMany.mockResolvedValue([{ userId: 'u2' }] as never);

    const comment = await service.createComment('d1', { content: '这里要补验收标准' }, author);

    expect(prisma.docComment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          documentId: 'd1',
          authorId: 'u1',
          content: '这里要补验收标准',
        }),
      }),
    );
    expect(prisma.docNotification.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ userId: 'u2', type: 'COMMENT_CREATED' }),
        ]),
      }),
    );
    expect((comment as { authorId: string }).authorId).toBe('u1');
  });

  it('回复二级评论 → 400', async () => {
    prisma.docComment.findFirst.mockResolvedValue({
      id: 'c1',
      documentId: 'd1',
      parentId: 'parent',
      authorId: 'u3',
    } as never);

    await expect(
      service.createComment('d1', { content: '回复', parentId: 'c1' }, author),
    ).rejects.toMatchObject({ response: { code: 'DOCS_400_COMMENT_DEPTH' } });
  });

  it('非作者编辑评论正文 → 403', async () => {
    prisma.docComment.findFirst.mockResolvedValue({
      id: 'c1',
      documentId: 'd1',
      authorId: 'u3',
    } as never);

    await expect(
      service.updateComment('c1', { content: '改内容' }, other),
    ).rejects.toMatchObject({ response: { code: 'DOCS_403_SPACE_ACCESS' } });
  });

  it('订阅空间：已存在时幂等 upsert', async () => {
    await service.upsertSubscription({ targetType: 'SPACE', targetId: 's1' }, author);

    expect(prisma.docSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId_targetType_targetId: {
            userId: 'u1',
            targetType: 'SPACE',
            targetId: 's1',
          },
        },
      }),
    );
  });

  it('通知列表只查当前用户且返回未读数', async () => {
    prisma.docNotification.count.mockResolvedValueOnce(0).mockResolvedValueOnce(3);

    await service.listNotifications({ page: 1, size: 20, unreadOnly: false }, author);

    expect(prisma.docNotification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u1' } }),
    );
  });

  it('标记他人通知已读 → 404', async () => {
    prisma.docNotification.updateMany.mockResolvedValue({ count: 0 } as never);
    prisma.docNotification.findFirst.mockResolvedValue(null as never);

    await expect(service.markNotificationRead('n1', author)).rejects.toThrow('通知不存在');
  });
});