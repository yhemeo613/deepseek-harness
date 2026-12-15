import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ReviewService } from './review.service.js';
import { rejectReviewSchema } from './dto/review.dto.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthUser } from '../../auth/auth.types.js';

const submitter: AuthUser = { id: 'u1', email: 'product@example.com', role: 'USER' };
const reviewer: AuthUser = { id: 'u2', email: 'pm@example.com', role: 'USER' };
const outsider: AuthUser = { id: 'u3', email: 'other@example.com', role: 'USER' };

const space = {
  id: 's1',
  ownerId: 'owner1',
  visibility: 'INTERNAL',
  status: 'ACTIVE',
  name: '产品文档',
  slug: 'product',
};

const document = {
  id: 'd1',
  spaceId: 's1',
  name: '登录改版',
  currentVersionId: 'v2',
  currentVersionNo: 2,
};

const pendingReview = {
  id: 'r1',
  documentId: 'd1',
  versionId: 'v2',
  versionNo: 2,
  submitterId: 'u1',
  submitterName: 'product@example.com',
  reviewerId: null,
  reviewerName: null,
  status: 'SUBMITTED',
  comment: '请评审',
  createdAt: new Date('2026-12-15T16:30:00Z'),
  reviewedAt: null,
};

function buildPrisma() {
  const prisma = {
    docSpace: { findFirst: jest.fn(async () => space) },
    docSpaceMember: { findUnique: jest.fn(async () => null) },
    docDocument: { findFirst: jest.fn(async () => document) },
    docVersion: {
      findFirst: jest.fn(async () => ({ id: 'v1', versionNo: 1 })),
      findUnique: jest.fn(async () => ({ id: 'v2', versionNo: 2 })),
    },
    docReview: {
      findFirst: jest.fn(async () => null),
      findMany: jest.fn(async () => [pendingReview]),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'r1',
        ...data,
        createdAt: new Date('2026-12-15T16:30:00Z'),
        reviewedAt: null,
      })),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...pendingReview,
        ...data,
      })),
    },
    docActivity: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'a1',
        ...data,
      })),
    },
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
  };
  return prisma;
}

describe('ReviewService', () => {
  let prisma: ReturnType<typeof buildPrisma>;
  let service: ReviewService;

  beforeEach(() => {
    prisma = buildPrisma();
    service = new ReviewService(prisma as unknown as PrismaService);
  });

  it('提交评审：缺省当前版本，创建 SUBMITTED 并写文档时间线', async () => {
    const review = await service.submit('d1', { comment: '请评审' }, submitter);

    expect(prisma.docReview.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          documentId: 'd1',
          versionId: 'v2',
          versionNo: 2,
          submitterId: 'u1',
          status: 'SUBMITTED',
          comment: '请评审',
        }),
      }),
    );
    expect(prisma.docActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          documentId: 'd1',
          action: 'UPDATE',
          summary: '提交评审 V2',
          detail: expect.objectContaining({ reviewId: 'r1', status: 'SUBMITTED', versionNo: 2 }),
        }),
      }),
    );
    expect(review.status).toBe('SUBMITTED');
    expect(review.versionNo).toBe(2);
  });

  it('同一版本已有待评审记录 → 409 REVIEW_PENDING', async () => {
    prisma.docReview.findFirst.mockResolvedValue(pendingReview as never);

    await expect(service.submit('d1', {}, submitter)).rejects.toMatchObject({
      response: { code: 'DOCS_409_REVIEW_PENDING' },
    });
    expect(prisma.docReview.create).not.toHaveBeenCalled();
  });

  it('评审通过：仅 SUBMITTED 可流转，记录评审人与时间', async () => {
    prisma.docReview.findFirst.mockResolvedValue(pendingReview as never);

    const review = await service.approve('r1', { comment: '同意发布' }, reviewer);

    expect(prisma.docReview.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'r1' },
        data: expect.objectContaining({
          status: 'APPROVED',
          reviewerId: 'u2',
          reviewerName: 'pm@example.com',
          comment: '同意发布',
          reviewedAt: expect.any(Date),
        }),
      }),
    );
    expect(prisma.docActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ summary: '评审通过 V2' }),
      }),
    );
    expect(review.status).toBe('APPROVED');
  });

  it('已结束的评审再次通过 → 409 REVIEW_STATUS', async () => {
    prisma.docReview.findFirst.mockResolvedValue({
      ...pendingReview,
      status: 'APPROVED',
    } as never);

    await expect(service.approve('r1', {}, reviewer)).rejects.toMatchObject({
      response: { code: 'DOCS_409_REVIEW_STATUS' },
    });
    expect(prisma.docReview.update).not.toHaveBeenCalled();
  });

  it('驳回必须填写意见；合法意见写入 REJECTED 与时间线', async () => {
    expect(rejectReviewSchema.safeParse({}).success).toBe(false);
    expect(rejectReviewSchema.safeParse({ comment: '  ' }).success).toBe(false);

    prisma.docReview.findFirst.mockResolvedValue(pendingReview as never);
    await service.reject('r1', { comment: '缺少验收标准' }, reviewer);

    expect(prisma.docReview.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'REJECTED', comment: '缺少验收标准' }),
      }),
    );
    expect(prisma.docActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          summary: '评审驳回 V2：缺少验收标准',
        }),
      }),
    );
  });

  it('PRIVATE 空间非成员提交评审 → 403', async () => {
    prisma.docSpace.findFirst.mockResolvedValue({
      ...space,
      visibility: 'PRIVATE',
    } as never);

    await expect(service.submit('d1', {}, outsider)).rejects.toMatchObject({
      response: { code: 'DOCS_403_SPACE_ACCESS' },
    });
  });

  it('评审意见列表按时间倒序返回', async () => {
    const list = await service.list('d1', submitter);

    expect(prisma.docReview.findMany).toHaveBeenCalledWith({
      where: { documentId: 'd1' },
      orderBy: { createdAt: 'desc' },
    });
    expect(list).toHaveLength(1);
  });
});