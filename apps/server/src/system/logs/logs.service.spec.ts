import { describe, expect, it, jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import { LogsService } from './logs.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';

const logRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'log-1',
  module: 'system:user',
  action: 'create',
  targetType: 'user',
  targetId: 'u-1',
  description: null,
  requestMethod: 'POST',
  requestUrl: '/api/v1/system/users',
  requestId: 'req-1',
  actorId: 'admin-1',
  actorName: 'admin@example.com',
  ip: '127.0.0.1',
  userAgent: 'jest',
  body: { email: 'a@b.com' },
  before: null,
  after: { id: 'u-1' },
  success: true,
  errorMessage: null,
  durationMs: 12,
  createdAt: new Date('2026-12-15T10:00:00Z'),
  ...overrides,
});

function buildService(rows: ReturnType<typeof logRow>[] = [logRow()], total?: number) {
  const prisma = {
    logOper: {
      findMany: jest.fn(async () => rows),
      count: jest.fn(async () => total ?? rows.length),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
        rows.find((row) => row.id === where.id) ?? null,
      ),
    },
    $transaction: jest.fn(async (ops: unknown[]) => Promise.all(ops as Promise<never>[])),
  };
  const service = new LogsService(prisma as unknown as PrismaService);
  return { service, prisma };
}

describe('LogsService', () => {
  it('列表：默认分页并倒序返回统一结构', async () => {
    const { service, prisma } = buildService([logRow()], 1);
    const result = await service.list({ page: 1, size: 20 });

    expect(result.items).toHaveLength(1);
    expect(result.meta).toEqual({
      page: 1,
      size: 20,
      total: 1,
      totalPages: 1,
      hasNext: false,
    });
    const arg = (prisma.logOper.findMany as unknown as jest.Mock).mock.calls[0][0] as {
      orderBy: unknown;
      skip: number;
      take: number;
    };
    expect(arg.orderBy).toEqual({ createdAt: 'desc' });
    expect(arg.skip).toBe(0);
    expect(arg.take).toBe(20);
  });

  it('列表：模块/动作/成功状态/操作人/目标 全部进入过滤条件', async () => {
    const { service, prisma } = buildService([]);
    await service.list({
      page: 2,
      size: 10,
      module: 'system:role',
      action: 'delete',
      success: false,
      actorId: 'admin-1',
      targetType: 'role',
      targetId: 'r-1',
    });

    const arg = (prisma.logOper.findMany as unknown as jest.Mock).mock.calls[0][0] as {
      where: Record<string, unknown>;
      skip: number;
    };
    expect(arg.where).toMatchObject({
      module: { contains: 'system:role', mode: 'insensitive' },
      action: { contains: 'delete', mode: 'insensitive' },
      success: false,
      actorId: 'admin-1',
      targetType: 'role',
      targetId: 'r-1',
    });
    expect(arg.skip).toBe(10);
  });

  it('列表：时间范围转换为 Date 边界', async () => {
    const { service, prisma } = buildService([]);
    await service.list({
      page: 1,
      size: 20,
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-31T23:59:59.000Z',
    });

    const arg = (prisma.logOper.findMany as unknown as jest.Mock).mock.calls[0][0] as {
      where: { createdAt: { gte: Date; lte: Date } };
    };
    expect(arg.where.createdAt.gte).toBeInstanceOf(Date);
    expect(arg.where.createdAt.lte).toBeInstanceOf(Date);
  });

  it('详情：存在则返回完整记录', async () => {
    const { service } = buildService();
    const detail = await service.detail('log-1');
    expect(detail.id).toBe('log-1');
    expect(detail.after).toEqual({ id: 'u-1' });
  });

  it('详情：不存在 → 404', async () => {
    const { service } = buildService([]);
    await expect(service.detail('missing')).rejects.toThrow(NotFoundException);
  });
});