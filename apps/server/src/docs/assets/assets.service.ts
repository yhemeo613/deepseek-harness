import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { DocSpace, DocSpaceMemberRole } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditContext } from '../../common/audit/audit.context.js';
import { assertValidSha } from '../storage/local-blob-store.js';
import { BLOB_STORE, type AssetBlobStore } from '../storage/blob-store.js';
import {
  ASSET_ERROR_CODES,
  assetUrl,
  assertAssetSize,
  resolveAssetExt,
} from './assets.constants.js';

/** 控制器只关心图片元数据；与 Express.Multer.File 结构兼容，便于单测。 */
export interface UploadedImage {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

export interface AssetUploadResult {
  sha256: string;
  ext: string;
  mimeType: string;
  size: number;
  url: string;
}

export interface AssetReadResult {
  buffer: Buffer;
  mimeType: string;
  size: number;
}

/**
 * 富文本图片：内容寻址上传 + 空间权限受控读取。
 *
 * - 图片按 sha256 全局去重，`doc_asset(spaceId, sha256)` 记录空间归属与上传者；
 * - 上传/读取都先校验空间可见性，存储桶本身不暴露；
 * - 返回的 URL 是稳定内部地址，可长期写入历史版本正文。
 */
@Injectable()
export class AssetsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(BLOB_STORE) private readonly blobStore: AssetBlobStore,
  ) {}

  // ---------------------------------------------------------------- 空间与权限

  private async getSpace(spaceId: string): Promise<DocSpace> {
    const space = await this.prisma.docSpace.findFirst({ where: { id: spaceId } });
    if (!space) {
      throw new NotFoundException({
        code: ASSET_ERROR_CODES.SPACE_NOT_FOUND,
        message: '空间不存在',
      });
    }
    return space;
  }

  private async memberRole(
    spaceId: string,
    userId: string,
  ): Promise<DocSpaceMemberRole | null> {
    const member = await this.prisma.docSpaceMember.findUnique({
      where: { spaceId_userId: { spaceId, userId } },
    });
    return member?.role ?? null;
  }

  /** 读权限：管理员 / 空间所有者 / INTERNAL 登录用户 / PRIVATE 成员。 */
  private async assertSpaceRead(space: DocSpace, user: AuthUser): Promise<void> {
    if (user.role === 'ADMIN' || space.ownerId === user.id) return;
    if (space.visibility === 'INTERNAL') return;
    const role = await this.memberRole(space.id, user.id);
    if (!role) {
      throw new ForbiddenException({
        code: ASSET_ERROR_CODES.SPACE_ACCESS_DENIED,
        message: '无权访问该空间',
      });
    }
  }

  /** 写权限：管理员 / 空间所有者 / EDITOR / OWNER；停用空间只读。 */
  private async assertSpaceWrite(space: DocSpace, user: AuthUser): Promise<void> {
    if (space.status === 'DISABLED') {
      throw new ConflictException({
        code: ASSET_ERROR_CODES.SPACE_DISABLED,
        message: '空间已停用，仅可查看',
      });
    }
    if (user.role === 'ADMIN' || space.ownerId === user.id) return;
    const role = await this.memberRole(space.id, user.id);
    if (role !== 'EDITOR' && role !== 'OWNER') {
      throw new ForbiddenException({
        code: ASSET_ERROR_CODES.SPACE_ACCESS_DENIED,
        message: '无编辑权限',
      });
    }
  }

  // ---------------------------------------------------------------- 上传 / 读取

  async upload(
    spaceId: string,
    file: UploadedImage | undefined,
    user: AuthUser,
  ): Promise<AssetUploadResult> {
    const space = await this.getSpace(spaceId);
    await this.assertSpaceWrite(space, user);

    if (!file?.buffer) {
      throw new BadRequestException({
        code: ASSET_ERROR_CODES.MISSING,
        message: '请使用 file 字段上传图片',
      });
    }

    const mimeType = file.mimetype.trim().toLowerCase();
    const ext = resolveAssetExt(mimeType);
    const data = file.buffer;
    assertAssetSize(data.byteLength);

    const sha256 = createHash('sha256').update(data).digest('hex');
    await this.blobStore.putAsset(sha256, ext, data, mimeType);

    // 重复上传同一张图：保留首次上传者与扩展名，不重复占用存储。
    const asset = await this.prisma.docAsset.upsert({
      where: { spaceId_sha256: { spaceId, sha256 } },
      create: {
        spaceId,
        sha256,
        ext,
        mimeType,
        size: data.byteLength,
        uploadedBy: user.id,
        refCount: 1,
      },
      update: {},
    });

    AuditContext.set({
      targetId: asset.id,
      after: {
        spaceId,
        sha256,
        ext,
        mimeType,
        size: data.byteLength,
        uploadedBy: asset.uploadedBy,
      },
    });

    return {
      sha256,
      ext,
      mimeType,
      size: data.byteLength,
      url: assetUrl(spaceId, sha256),
    };
  }

  async getAsset(
    spaceId: string,
    sha256: string,
    user: AuthUser,
  ): Promise<AssetReadResult> {
    assertValidSha(sha256);

    const space = await this.getSpace(spaceId);
    await this.assertSpaceRead(space, user);

    const asset = await this.prisma.docAsset.findUnique({
      where: { spaceId_sha256: { spaceId, sha256 } },
    });
    if (!asset) {
      throw new NotFoundException({
        code: ASSET_ERROR_CODES.NOT_FOUND,
        message: '图片不存在',
      });
    }

    const buffer = await this.blobStore.getAsset(sha256, asset.ext);
    return { buffer, mimeType: asset.mimeType, size: buffer.byteLength };
  }
}