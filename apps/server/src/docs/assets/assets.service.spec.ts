import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { AuthUser } from '../../auth/auth.types.js';
import { AuditContext } from '../../common/audit/audit.context.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { AssetBlobStore } from '../storage/blob-store.js';
import {
  ASSET_MAX_BYTES,
  assertAssetSize,
  resolveAssetExt,
} from './assets.constants.js';
import { AssetsService } from './assets.service.js';

const user: AuthUser = { id: 'u1', email: 'u1@example.com', role: 'USER' };
const outsider: AuthUser = { id: 'u9', email: 'u9@example.com', role: 'USER' };

const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const validSha = 'a'.repeat(64);
const shaOfPng = createHash('sha256').update(pngBytes).digest('hex');

const internalSpace = {
  id: 's1',
  name: '产品文档',
  slug: 'product-docs',
  visibility: 'INTERNAL',
  status: 'ACTIVE',
  ownerId: 'owner1',
};

interface MockOptions {
  space?: Record<string, unknown> | null;
  memberRole?: 'VIEWER' | 'EDITOR' | 'OWNER' | null;
  asset?: Record<string, unknown> | null;
}

function buildPrisma(options: MockOptions = {}) {
  const prisma = {
    docSpace: {
      findFirst: jest.fn(async () =>
        options.space === undefined ? internalSpace : options.space,
      ),
    },
    docSpaceMember: {
      findUnique: jest.fn(async () =>
        (options.memberRole === undefined ? 'EDITOR' : options.memberRole)
          ? { role: options.memberRole ?? 'EDITOR' }
          : null,
      ),
    },
    docAsset: {
      upsert: jest.fn(
        async ({ create }: { create: Record<string, unknown> }) => ({
          id: 'a1',
          ...create,
          createdAt: new Date('2026-12-15T12:00:00Z'),
        }),
      ),
      findUnique: jest.fn(async () =>
        options.asset === undefined
          ? {
              id: 'a1',
              spaceId: 's1',
              sha256: validSha,
              ext: 'png',
              mimeType: 'image/png',
              size: pngBytes.length,
              uploadedBy: 'u1',
              refCount: 1,
            }
          : options.asset,
      ),
    },
  };
  return prisma;
}

function buildBlobStore(): AssetBlobStore {
  return {
    put: jest.fn(async () => undefined),
    get: jest.fn(async () => Buffer.alloc(0)),
    exists: jest.fn(async () => true),
    delete: jest.fn(async () => undefined),
    putAsset: jest.fn(async () => undefined),
    getAsset: jest.fn(async () => Buffer.from('img')),
  };
}

function uploadFile(overrides: Partial<{ buffer: Buffer; mimetype: string; size: number }> = {}) {
  return {
    buffer: pngBytes,
    mimetype: 'image/png',
    size: pngBytes.length,
    ...overrides,
  };
}

async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('预期抛错，但调用成功返回');
}

describe('AssetsService', () => {
  let prisma: ReturnType<typeof buildPrisma>;
  let blobStore: AssetBlobStore;
  let service: AssetsService;

  function setup(options: MockOptions = {}) {
    prisma = buildPrisma(options);
    blobStore = buildBlobStore();
    service = new AssetsService(prisma as unknown as PrismaService, blobStore);
    return { prisma, blobStore, service };
  }

  beforeEach(() => {
    setup();
  });

  describe('上传', () => {
    it('png 上传：content-addressed 落盘、doc_asset upsert、返回稳定 URL', async () => {
      let result: Awaited<ReturnType<AssetsService['upload']>> | undefined;

      await AuditContext.run({}, async () => {
        result = await service.upload('s1', uploadFile(), user);

        expect(AuditContext.current()).toMatchObject({
          targetId: 'a1',
          after: {
            spaceId: 's1',
            sha256: shaOfPng,
            ext: 'png',
            mimeType: 'image/png',
            size: pngBytes.length,
          },
        });
      });

      expect(result).toEqual({
        sha256: shaOfPng,
        ext: 'png',
        mimeType: 'image/png',
        size: pngBytes.length,
        url: `/api/v1/docs/spaces/s1/assets/${shaOfPng}`,
      });
      expect(blobStore.putAsset).toHaveBeenCalledWith(
        shaOfPng,
        'png',
        pngBytes,
        'image/png',
      );
      expect(prisma.docAsset.upsert).toHaveBeenCalledWith({
        where: { spaceId_sha256: { spaceId: 's1', sha256: shaOfPng } },
        create: {
          spaceId: 's1',
          sha256: shaOfPng,
          ext: 'png',
          mimeType: 'image/png',
          size: pngBytes.length,
          uploadedBy: 'u1',
          refCount: 1,
        },
        update: {},
      });
    });

    it('jpeg 统一映射为 jpg 扩展名', async () => {
      await service.upload(
        's1',
        uploadFile({ mimetype: 'image/jpeg' }),
        user,
      );

      expect(blobStore.putAsset).toHaveBeenCalledWith(
        shaOfPng,
        'jpg',
        pngBytes,
        'image/jpeg',
      );
    });

    it('MIME 不支持返回 400 DOCS_400_ASSET_TYPE，不落盘', async () => {
      const error = await captureError(
        service.upload('s1', uploadFile({ mimetype: 'image/svg+xml' }), user),
      );

      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getStatus()).toBe(400);
      expect((error as BadRequestException).getResponse()).toMatchObject({
        code: 'DOCS_400_ASSET_TYPE',
      });
      expect(blobStore.putAsset).not.toHaveBeenCalled();
      expect(prisma.docAsset.upsert).not.toHaveBeenCalled();
    });

    it('超过 5MB 返回 413 DOCS_413_ASSET_TOO_LARGE', async () => {
      const huge = Buffer.alloc(ASSET_MAX_BYTES + 1);
      const error = await captureError(
        service.upload('s1', { buffer: huge, mimetype: 'image/png', size: huge.length }, user),
      );

      expect(error).toBeInstanceOf(PayloadTooLargeException);
      expect((error as PayloadTooLargeException).getStatus()).toBe(413);
      expect((error as PayloadTooLargeException).getResponse()).toMatchObject({
        code: 'DOCS_413_ASSET_TOO_LARGE',
      });
      expect(blobStore.putAsset).not.toHaveBeenCalled();
    });

    it('停用空间上传返回 409', async () => {
      setup({ space: { ...internalSpace, status: 'DISABLED' } });

      const error = await captureError(service.upload('s1', uploadFile(), user));

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getStatus()).toBe(409);
      expect((error as ConflictException).getResponse()).toMatchObject({
        code: 'DOCS_409_SPACE_DISABLED',
      });
    });

    it('非成员（VIEWER 都不算）不能上传：403', async () => {
      setup({ memberRole: 'VIEWER' });

      await expect(
        service.upload('s1', uploadFile(), user),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('读取', () => {
    it('PRIVATE 空间成员可读：按 doc_asset 的 ext 从存储取回', async () => {
      setup({
        space: { ...internalSpace, visibility: 'PRIVATE', ownerId: 'owner1' },
        memberRole: 'VIEWER',
        asset: {
          id: 'a1',
          spaceId: 's1',
          sha256: validSha,
          ext: 'jpg',
          mimeType: 'image/jpeg',
          size: 4,
          uploadedBy: 'owner1',
          refCount: 1,
        },
      });
      const buffer = Buffer.from('img!');
      jest.mocked(blobStore.getAsset).mockResolvedValueOnce(buffer);

      await expect(service.getAsset('s1', validSha, user)).resolves.toEqual({
        buffer,
        mimeType: 'image/jpeg',
        size: 4,
      });
      expect(blobStore.getAsset).toHaveBeenCalledWith(validSha, 'jpg');
    });

    it('PRIVATE 非成员读取 403，且不查询资产/存储', async () => {
      setup({
        space: { ...internalSpace, visibility: 'PRIVATE' },
        memberRole: null,
      });

      const error = await captureError(service.getAsset('s1', validSha, outsider));

      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        code: 'DOCS_403_SPACE_ACCESS',
      });
      expect(prisma.docAsset.findUnique).not.toHaveBeenCalled();
      expect(blobStore.getAsset).not.toHaveBeenCalled();
    });

    it('sha256 非法立即 400，不查空间', async () => {
      const error = await captureError(service.getAsset('s1', 'not-a-sha', user));

      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getStatus()).toBe(400);
      expect(prisma.docSpace.findFirst).not.toHaveBeenCalled();
    });

    it('资产不属于该空间返回 404 DOCS_404_ASSET_NOT_FOUND', async () => {
      setup({ asset: null });

      const error = await captureError(service.getAsset('s1', validSha, user));

      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as NotFoundException).getResponse()).toMatchObject({
        code: 'DOCS_404_ASSET_NOT_FOUND',
      });
      expect(blobStore.getAsset).not.toHaveBeenCalled();
    });
  });
});

describe('资产校验函数', () => {
  it('MIME 白名单与扩展名映射', () => {
    expect(resolveAssetExt('image/png')).toBe('png');
    expect(resolveAssetExt('IMAGE/JPEG')).toBe('jpg');
    expect(resolveAssetExt('image/webp')).toBe('webp');
    expect(resolveAssetExt('image/gif')).toBe('gif');
    expect(() => resolveAssetExt('image/svg+xml')).toThrow(BadRequestException);
    expect(() => resolveAssetExt('application/pdf')).toThrow(BadRequestException);
  });

  it('5MB 边界：恰好 5MB 允许，超出 1 字节拒绝', () => {
    expect(() => assertAssetSize(ASSET_MAX_BYTES)).not.toThrow();
    expect(() => assertAssetSize(ASSET_MAX_BYTES + 1)).toThrow(PayloadTooLargeException);
    expect(() => assertAssetSize(0)).toThrow(BadRequestException);
  });
});