import { describe, expect, it, jest } from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { OrgsService, buildOrgTree } from './orgs.service.js';
import type { PrismaService } from '../../prisma/prisma.service.js';

const org = (id: string, parentId: string | null, sort = 0) => ({
  id,
  name: `部门${id}`,
  code: id.toUpperCase(),
  parentId,
  sort,
  status: 'ENABLED' as const,
});

function buildService(rows: ReturnType<typeof org>[]) {
  const prisma = {
    organization: {
      findMany: jest.fn(async () => rows),
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
        rows.find((row) => row.id === where.id) ?? null,
      ),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'new',
        ...data,
      })),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: object }) => ({
        id: where.id,
        ...data,
      })),
      delete: jest.fn(async () => undefined),
      count: jest.fn(async () => 0),
    },
    user: { count: jest.fn(async () => 0) },
  };
  return { service: new OrgsService(prisma as unknown as PrismaService), prisma };
}

describe('buildOrgTree', () => {
  it('组装多级树并按 sort 排序', () => {
    const tree = buildOrgTree([
      org('hq', null, 1),
      org('rd', 'hq', 2),
      org('prod', 'hq', 1),
      org('platform', 'rd', 1),
    ]);
    expect(tree).toHaveLength(1);
    expect(tree[0].children.map((n) => n.id)).toEqual(['prod', 'rd']);
    expect(tree[0].children[1].children[0].id).toBe('platform');
  });

  it('父节点缺失时提升为根', () => {
    const tree = buildOrgTree([org('orphan', 'missing')]);
    expect(tree).toHaveLength(1);
    expect(tree[0].id).toBe('orphan');
  });
});

describe('OrgsService', () => {
  it('create：父部门不存在 → 404', async () => {
    const { service } = buildService([org('hq', null)]);
    await expect(
      service.create({ name: '新部门', code: 'NEW', parentId: 'nope', sort: 0, status: 'ENABLED' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('create：根部门成功', async () => {
    const { service, prisma } = buildService([org('hq', null)]);
    const created = await service.create({
      name: '新部门',
      code: 'NEW',
      sort: 0,
      status: 'ENABLED',
    });
    expect(prisma.organization.create).toHaveBeenCalled();
    expect(created.id).toBe('new');
  });

  it('update：移动到自身 → 409', async () => {
    const { service } = buildService([org('a', null)]);
    await expect(service.update('a', { parentId: 'a' })).rejects.toThrow(ConflictException);
  });

  it('update：移动到自己的子孙 → 409（防环）', async () => {
    // a → b → c，把 a 挂到 c 下会成环
    const { service } = buildService([org('a', null), org('b', 'a'), org('c', 'b')]);
    await expect(service.update('a', { parentId: 'c' })).rejects.toThrow(ConflictException);
  });

  it('update：合法移动 → 成功', async () => {
    const { service } = buildService([org('a', null), org('b', null), org('c', 'b')]);
    const updated = await service.update('c', { parentId: 'a' });
    expect(updated.id).toBe('c');
  });

  it('update：目标部门不存在 → 404', async () => {
    const { service } = buildService([org('a', null)]);
    await expect(service.update('missing', { name: 'x' })).rejects.toThrow(NotFoundException);
  });

  it('remove：有子部门 → 409', async () => {
    const { service, prisma } = buildService([org('a', null), org('b', 'a')]);
    prisma.organization.count.mockResolvedValueOnce(2);
    await expect(service.remove('a')).rejects.toThrow(ConflictException);
  });

  it('remove：有成员 → 409', async () => {
    const { service, prisma } = buildService([org('a', null)]);
    prisma.user.count.mockResolvedValueOnce(3);
    await expect(service.remove('a')).rejects.toThrow(ConflictException);
  });

  it('remove：空叶子部门 → 成功（逻辑删除，行保留）', async () => {
    const { service, prisma } = buildService([org('a', null)]);
    const result = await service.remove('a');
    expect(result).toEqual({ id: 'a' });
    // 软删除：走 update 写 deletedAt，绝不调用物理 delete
    expect(prisma.organization.update).toHaveBeenCalled();
    expect(prisma.organization.delete).not.toHaveBeenCalled();
    const updateArg = (prisma.organization.update as unknown as jest.Mock).mock.calls[0][0] as {
      data: { deletedAt: Date };
    };
    expect(updateArg.data.deletedAt).toBeInstanceOf(Date);
  });
});