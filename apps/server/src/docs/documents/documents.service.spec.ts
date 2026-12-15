import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DocumentsService } from './documents.service.js';
import type { BlobStore } from '../storage/blob-store.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthUser } from '../../auth/auth.types.js';

const user: AuthUser = { id: 'u1', email: 'u1@example.com', role: 'USER' };

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

const space = {
  id: 's1',
  name: '产品文档',
  slug: 'product-docs',
  visibility: 'INTERNAL',
  status: 'ACTIVE',
  ownerId: 'u1',
};

const doc = {
  id: 'd1',
  spaceId: 's1',
  folderId: 'f1',
  path: '需求/登录.html',
  name: '登录',
  ext: 'html',
  currentVersionId: 'v2',
  currentVersionNo: 2,
  size: 10,
  ownerId: 'u1',
  status: 'ACTIVE',
  createdAt: new Date('2026-12-15T10:00:00Z'),
  updatedAt: new Date('2026-12-15T10:00:00Z'),
};

function buildPrisma() {
  const prisma = {
    docSpace: { findFirst: jest.fn(async () => space) },
    docSpaceMember: { findUnique: jest.fn(async () => ({ role: 'EDITOR' })) },
    docFolder: { findFirst: jest.fn(async () => ({ id: 'f1', path: '需求' })) },
    docDocument: {
      findFirst: jest.fn(async () => doc),
      findMany: jest.fn(async () => [doc]),
      count: jest.fn(async () => 1),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...doc,
        ...data,
        currentVersionNo: 0,
      })),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...doc,
        ...data,
      })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    docVersion: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'v3',
        ...data,
      })),
      findUnique: jest.fn(async () => ({ id: 'v2', blobSha: sha256('旧内容'), size: 9 })),
      findFirst: jest.fn(async () => ({ id: 'v1', blobSha: sha256('旧内容'), size: 9, versionNo: 1 })),
      findMany: jest.fn(async () => []),
      count: jest.fn(async () => 0),
    },
    docBlob: {
      upsert: jest.fn(async () => ({})),
      update: jest.fn(async () => ({})),
    },
    docActivity: { create: jest.fn(async () => ({})) },
    docSearchIndex: {
      create: jest.fn(async () => ({})),
      updateMany: jest.fn(async () => ({ count: 1 })),
      findUnique: jest.fn(async () => null),
    },
    $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
  };
  return prisma;
}

function buildBlobStore(): BlobStore {
  return {
    put: jest.fn(async () => undefined),
    get: jest.fn(async () => Buffer.from('<p>正文</p>', 'utf8')),
    exists: jest.fn(async () => true),
    delete: jest.fn(async () => undefined),
  };
}

describe('DocumentsService', () => {
  let prisma: ReturnType<typeof buildPrisma>;
  let blobStore: BlobStore;
  let collab: { notifyDocumentEvent: jest.Mock };
  let service: DocumentsService;

  beforeEach(() => {
    prisma = buildPrisma();
    blobStore = buildBlobStore();
    collab = { notifyDocumentEvent: jest.fn(async () => undefined) };
    service = new DocumentsService(
      prisma as unknown as PrismaService,
      blobStore,
      collab as never,
    );
  });

  it('新建文档：生成 V1、写入 blob 与 CREATE 变更', async () => {
    const result = await service.create(
      's1',
      { name: '登录', folderId: 'f1', content: '<p>正文</p>' },
      user,
    );

    expect(prisma.docDocument.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ path: '需求/登录.html', ext: 'html', spaceId: 's1' }),
      }),
    );
    expect(prisma.docVersion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          versionNo: 1,
          action: 'CREATE',
          changeStat: expect.objectContaining({ summary: '新建文档，共 1 个内容块' }),
        }),
      }),
    );
    expect(prisma.docActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'CREATE' }) }),
    );
    expect(result.content).toBe('<p>正文</p>');
  });

  it('保存版本：baseVersionId 过期 → 409 VERSION_CONFLICT', async () => {
    await expect(
      service.saveVersion('d1', { baseVersionId: 'v1', content: '<p>新</p>' }, user),
    ).rejects.toThrow(ConflictException);
    await expect(
      service.saveVersion('d1', { baseVersionId: 'v1', content: '<p>新</p>' }, user),
    ).rejects.toMatchObject({
      response: { code: 'DOCS_409_VERSION_CONFLICT' },
    });
  });

  it('保存版本：内容与当前版本相同 → 409 DUPLICATE_CONTENT', async () => {
    prisma.docVersion.findUnique.mockResolvedValue({
      id: 'v2',
      blobSha: sha256('<p>同样</p>'),
      size: 9,
    } as never);

    await expect(
      service.saveVersion('d1', { baseVersionId: 'v2', content: '<p>同样</p>' }, user),
    ).rejects.toMatchObject({
      response: { code: 'DOCS_409_DUPLICATE_CONTENT' },
    });
  });

  it('保存版本：版本号 +1，并以 currentVersionId 做乐观锁更新', async () => {
    const version = await service.saveVersion(
      'd1',
      { baseVersionId: 'v2', content: '<p>新内容</p>', message: '改文案' },
      user,
    );

    expect(prisma.docVersion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          versionNo: 3,
          action: 'UPDATE',
          message: '改文案',
          changeStat: expect.objectContaining({ modified: 1, summary: '修改 1 段' }),
        }),
      }),
    );
    expect(prisma.docDocument.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'd1', currentVersionId: 'v2' },
        data: expect.objectContaining({ currentVersionNo: 3 }),
      }),
    );
    expect(prisma.docActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'UPDATE' }) }),
    );
    expect((version as { versionNo: number }).versionNo).toBe(3);
  });

  it('PRIVATE 空间非成员读取 → 403 SPACE_ACCESS', async () => {
    prisma.docSpace.findFirst.mockResolvedValue({
      ...space,
      visibility: 'PRIVATE',
      ownerId: 'other',
    } as never);
    prisma.docSpaceMember.findUnique.mockResolvedValue(null as never);

    await expect(service.getById('d1', {}, user)).rejects.toMatchObject({
      response: { code: 'DOCS_403_SPACE_ACCESS' },
    });
  });

  it('删除文档：软删除并写入 30 天后的清理时间', async () => {
    await service.remove('d1', user);

    const call = prisma.docDocument.update.mock.calls.at(-1)?.[0] as {
      data: { status: string; deletedAt: Date; purgeAt: Date };
    };
    expect(call.data.status).toBe('DELETED');
    const days = (call.data.purgeAt.getTime() - call.data.deletedAt.getTime()) / 86_400_000;
    expect(days).toBeCloseTo(30, 5);
    expect(prisma.docActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'DELETE' }) }),
    );
  });

  // ---------------------------------------------------------------- 文件上传

  it('上传文档：首次上传按目录拼接路径，生成 V1 且 action=UPLOAD', async () => {
    const buffer = Buffer.from('# 产品方案\n\n正文', 'utf8');

    const result = await service.uploadDocument(
      's1',
      { originalname: '产品方案.MD', buffer },
      { folderId: 'f1' },
      user,
    );

    expect(prisma.docDocument.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          path: '需求/产品方案.md',
          name: '产品方案',
          ext: 'md',
          size: buffer.byteLength,
          currentVersionNo: 0,
        }),
      }),
    );
    expect(prisma.docBlob.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { sha: sha256(buffer) } }),
    );
    expect(prisma.docVersion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ versionNo: 1, action: 'UPLOAD' }),
      }),
    );
    expect(prisma.docDocument.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ currentVersionNo: 1 }),
      }),
    );
    expect(prisma.docSearchIndex.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ ext: 'md', title: '产品方案', versionNo: 1 }),
      }),
    );
    expect(prisma.docActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'CREATE', summary: '上传文档 V1' }),
      }),
    );
    expect(blobStore.put).toHaveBeenCalledWith(
      sha256(buffer),
      buffer,
      'text/markdown; charset=utf-8',
    );
    expect(collab.notifyDocumentEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'VERSION_CREATED', versionNo: 1 }),
    );
    expect(result).toBeDefined();
  });

  it('上传文档：不支持的扩展名 → 400 FILE_TYPE', async () => {
    await expect(
      service.uploadDocument(
        's1',
        { originalname: '安装包.exe', buffer: Buffer.from('x') },
        {},
        user,
      ),
    ).rejects.toMatchObject({ response: { code: 'DOCS_400_FILE_TYPE' } });
  });

  it('上传新版本：扩展名与文档不一致 → 409 EXT_MISMATCH', async () => {
    await expect(
      service.uploadVersion(
        'd1',
        { originalname: '新版.md', buffer: Buffer.from('# 新内容', 'utf8') },
        { baseVersionId: 'v2' },
        user,
      ),
    ).rejects.toMatchObject({ response: { code: 'DOCS_409_EXT_MISMATCH' } });
  });

  it('上传新版本：baseVersionId 过期 → 409 VERSION_CONFLICT', async () => {
    await expect(
      service.uploadVersion(
        'd1',
        { originalname: '新版.html', buffer: Buffer.from('<p>新内容</p>', 'utf8') },
        { baseVersionId: 'v1' },
        user,
      ),
    ).rejects.toMatchObject({ response: { code: 'DOCS_409_VERSION_CONFLICT' } });
  });

  it('上传新版本：内容与当前版本相同 → 409 DUPLICATE_CONTENT', async () => {
    const buffer = Buffer.from('旧内容', 'utf8');

    await expect(
      service.uploadVersion(
        'd1',
        { originalname: '旧内容.html', buffer },
        { baseVersionId: 'v2' },
        user,
      ),
    ).rejects.toMatchObject({ response: { code: 'DOCS_409_DUPLICATE_CONTENT' } });
  });

  it('上传新版本：版本号 +1、action=UPLOAD，并做乐观锁更新', async () => {
    const buffer = Buffer.from('<p>新版本</p>', 'utf8');

    const version = await service.uploadVersion(
      'd1',
      { originalname: '新版.html', buffer },
      { baseVersionId: 'v2', message: '替换附件' },
      user,
    );

    expect(prisma.docVersion.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          versionNo: 3,
          action: 'UPLOAD',
          message: '替换附件',
          blobSha: sha256(buffer),
        }),
      }),
    );
    expect(prisma.docDocument.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'd1', currentVersionId: 'v2' },
        data: expect.objectContaining({ currentVersionNo: 3, size: buffer.byteLength }),
      }),
    );
    expect(prisma.docActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'UPDATE', summary: '上传新版本 V3' }),
      }),
    );
    expect(collab.notifyDocumentEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'VERSION_CREATED', versionNo: 3 }),
    );
    expect((version as { versionNo: number }).versionNo).toBe(3);
  });
});