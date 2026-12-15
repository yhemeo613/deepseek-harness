import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { CompareService } from './compare.service.js';
import type { BlobStore } from '../storage/blob-store.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthUser } from '../../auth/auth.types.js';

const user: AuthUser = { id: 'u1', email: 'u1@example.com', role: 'USER' };

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

const OLD_HTML = '<h2>登录</h2><p>用户输入账号密码后点击登录按钮。</p>';
const NEW_HTML = '<h2>登录</h2><p>用户输入手机号和验证码后点击登录按钮。</p>';
const OLD_SHA = sha256(OLD_HTML);
const NEW_SHA = sha256(NEW_HTML);

const date = new Date('2026-12-15T10:00:00Z');

const space = {
  id: 's1',
  name: '产品文档',
  slug: 'product-docs',
  visibility: 'INTERNAL',
  status: 'ACTIVE',
  ownerId: 'u9',
};

const document = {
  id: 'd1',
  spaceId: 's1',
  folderId: null,
  path: '登录.html',
  name: '登录',
  ext: 'html',
  currentVersionId: 'v2',
  currentVersionNo: 2,
  size: NEW_HTML.length,
  ownerId: 'u1',
  status: 'ACTIVE',
  createdAt: date,
  updatedAt: date,
};

const v1 = {
  id: 'v1',
  documentId: 'd1',
  versionNo: 1,
  blobSha: OLD_SHA,
  size: OLD_HTML.length,
  message: '初稿',
  authorId: 'u1',
  authorName: 'u1@example.com',
  action: 'CREATE',
  changeStat: null,
  createdAt: date,
};

const v2 = {
  ...v1,
  id: 'v2',
  versionNo: 2,
  blobSha: NEW_SHA,
  size: NEW_HTML.length,
  message: '改文案',
  action: 'UPDATE',
};

interface Stub {
  (...args: any[]): Promise<any>;
  calls: any[][];
  setImpl(impl: (...args: any[]) => any): void;
}

/**
 * 最小调用记录桩：ESM + ts-jest 下 `jest` 全局不可用，
 * 且仓库未声明 @jest/globals，故不依赖 jest.fn。
 */
function stub(impl: (...args: any[]) => any): Stub {
  let current = impl;
  const fn = ((...args: any[]) => {
    fn.calls.push(args);
    return Promise.resolve(current(...args));
  }) as Stub;
  fn.calls = [];
  fn.setImpl = (next) => {
    current = next;
  };
  return fn;
}

const documentStub = () => stub(async () => document);

function buildPrisma() {
  const artifacts = new Map<string, unknown>();
  const prisma = {
    docDocument: {
      findFirst: documentStub(),
    },
    docSpace: {
      findFirst: stub(async () => space),
    },
    docSpaceMember: {
      findUnique: stub(async () => null),
    },
    docVersion: {
      findFirst: stub(async ({ where }: { where: Record<string, unknown> }) => {
        if (where.documentId !== undefined && where.documentId !== 'd1') return null;
        if (where.id !== undefined) return [v1, v2].find((row) => row.id === where.id) ?? null;
        if (where.versionNo !== undefined) {
          return [v1, v2].find((row) => row.versionNo === where.versionNo) ?? null;
        }
        return null;
      }),
      findUnique: stub(async ({ where }: { where: { id: string } }) =>
        [v1, v2].find((row) => row.id === where.id) ?? null,
      ),
    },
    docArtifact: {
      findUnique: stub(
        async ({
          where,
        }: {
          where: { blobSha_kind_extractorVersion: { blobSha: string } };
        }) => {
          const meta = artifacts.get(where.blobSha_kind_extractorVersion.blobSha);
          return meta ? { meta } : null;
        },
      ),
      upsert: stub(
        async ({
          where,
          create,
        }: {
          where: { blobSha_kind_extractorVersion: { blobSha: string } };
          create: { meta: unknown };
        }) => {
          artifacts.set(where.blobSha_kind_extractorVersion.blobSha, create.meta);
          return {};
        },
      ),
    },
    artifacts,
  };
  return prisma;
}

function buildBlobStore(): BlobStore {
  return {
    put: async () => undefined,
    get: async (sha: string) => {
      if (sha === OLD_SHA) return Buffer.from(OLD_HTML, 'utf8');
      if (sha === NEW_SHA) return Buffer.from(NEW_HTML, 'utf8');
      throw new Error(`unexpected sha ${sha}`);
    },
    exists: async () => true,
    delete: async () => undefined,
  };
}

function buildService(prisma: ReturnType<typeof buildPrisma>, blobStore: BlobStore) {
  return new CompareService(prisma as unknown as PrismaService, blobStore);
}

describe('CompareService', () => {
  let prisma: ReturnType<typeof buildPrisma>;
  let service: CompareService;

  beforeEach(() => {
    prisma = buildPrisma();
    service = buildService(prisma, buildBlobStore());
  });

  it('缺省 from/to：上一版 → 当前版，改一段识别为 modified', async () => {
    const result = await service.compare('d1', {}, user);

    expect(result.from).toEqual({
      id: 'v1',
      versionNo: 1,
      authorName: 'u1@example.com',
      createdAt: date,
    });
    expect(result.to.id).toBe('v2');
    expect(result.summary).toEqual({ added: 0, removed: 0, modified: 1, unchanged: 1 });
    expect(result.changes[1]).toMatchObject({
      type: 'modified',
      blockType: 'paragraph',
      oldText: '用户输入账号密码后点击登录按钮。',
      newText: '用户输入手机号和验证码后点击登录按钮。',
    });
    expect(result.cached).toBe(false);
    expect(result.degraded).toBe(false);

    const [upsertArgs] = prisma.docArtifact.upsert.calls[0];
    expect(upsertArgs).toMatchObject({
      where: {
        blobSha_kind_extractorVersion: {
          blobSha: OLD_SHA,
          kind: 'AST',
          extractorVersion: 'blocks-v2',
        },
      },
      create: {
        blobSha: OLD_SHA,
        kind: 'AST',
        extractorVersion: 'blocks-v2',
      },
    });
  });

  it('解析结果写入 DocArtifact，二次对比 cached=true 且不再读 blob', async () => {
    const blobStore = buildBlobStore();
    const getSpy = stub(async (sha: string) => blobStore.get(sha));
    const serviceWithSpy = buildService(prisma, { ...blobStore, get: getSpy });

    await serviceWithSpy.compare('d1', {}, user);
    expect(getSpy.calls).toHaveLength(2);

    const second = await serviceWithSpy.compare('d1', {}, user);

    expect(second.cached).toBe(true);
    expect(second.summary.modified).toBe(1);
    expect(getSpy.calls).toHaveLength(2);
    expect(prisma.docArtifact.upsert.calls).toHaveLength(2);
  });

  it('from=to → 409 DOCS_409_COMPARE_SAME_VERSION', async () => {
    await expect(service.compare('d1', { from: 'v2', to: 'v2' }, user)).rejects.toMatchObject({
      response: { code: 'DOCS_409_COMPARE_SAME_VERSION' },
    });
    await expect(service.compare('d1', { from: 'v2', to: 'v2' }, user)).rejects.toThrow(
      ConflictException,
    );
  });

  it('版本不属于该文档 → 404 DOCS_404_VERSION_NOT_FOUND', async () => {
    await expect(
      service.compare('d1', { from: 'v1', to: 'v-other' }, user),
    ).rejects.toMatchObject({
      response: { code: 'DOCS_404_VERSION_NOT_FOUND' },
    });
  });

  it('文档不存在 → 404 DOCS_404_DOCUMENT_NOT_FOUND', async () => {
    prisma.docDocument.findFirst.setImpl(async () => null);
    await expect(service.compare('missing', {}, user)).rejects.toMatchObject({
      response: { code: 'DOCS_404_DOCUMENT_NOT_FOUND' },
    });
    await expect(service.compare('missing', {}, user)).rejects.toThrow(NotFoundException);
  });

  it('PRIVATE 空间非成员 → 403 DOCS_403_SPACE_ACCESS', async () => {
    prisma.docSpace.findFirst.setImpl(async () => ({
      ...space,
      visibility: 'PRIVATE',
      ownerId: 'other',
    }));

    await expect(service.compare('d1', {}, user)).rejects.toMatchObject({
      response: { code: 'DOCS_403_SPACE_ACCESS' },
    });
    await expect(service.compare('d1', {}, user)).rejects.toThrow(ForbiddenException);
  });

  it('仅指定 to 时，from 取 to 的上一版', async () => {
    const result = await service.compare('d1', { to: 'v2' }, user);
    expect(result.from.id).toBe('v1');
    expect(result.to.id).toBe('v2');
  });
});