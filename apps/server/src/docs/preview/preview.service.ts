/**
 * P3-414 文档结构化预览。
 *
 * - xlsx → sheets（名称 + 行矩阵）
 * - pptx → slides（页码 + 段落）
 * - 其他 → extractBlocks 的 Block[]（html/md/docx/pdf…）
 *
 * 权限与文档详情一致：ADMIN / 空间所有者 / INTERNAL 登录用户 / 空间成员。
 */

import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { DocSpace } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { BLOB_STORE, type BlobStore } from '../storage/blob-store.js';
import { extractBlocks } from '../diff/extractors/index.js';
import { parsePptx } from '../diff/extractors/pptx.extractor.js';
import { parseXlsx } from '../diff/extractors/xlsx.extractor.js';
import type { PreviewQueryDto } from './dto/preview.dto.js';

const DOCUMENT_NOT_FOUND = 'DOCS_404_DOCUMENT_NOT_FOUND';
const VERSION_NOT_FOUND = 'DOCS_404_VERSION_NOT_FOUND';
const SPACE_ACCESS = 'DOCS_403_SPACE_ACCESS';

/** 与 packages/contracts 的 DocPreviewResult 保持结构一致。 */
export interface PreviewSheet {
  name: string;
  rows: string[][];
}

export interface PreviewSlide {
  index: number;
  paragraphs: string[];
}

export interface PreviewBlock {
  type: string;
  text: string;
  level?: number;
  sheet?: string;
  row?: number;
  slide?: number;
}

export interface DocPreviewResult {
  ext: string;
  kind: 'xlsx' | 'pptx' | 'blocks';
  sheets?: PreviewSheet[];
  slides?: PreviewSlide[];
  blocks?: PreviewBlock[];
  degraded: boolean;
}

@Injectable()
export class PreviewService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(BLOB_STORE) private readonly blobStore: BlobStore,
  ) {}

  // ---------------------------------------------------------------- 权限

  private async memberRole(spaceId: string, userId: string): Promise<string | null> {
    const member = await this.prisma.docSpaceMember.findUnique({
      where: { spaceId_userId: { spaceId, userId } },
    });
    return member?.role ?? null;
  }

  private async assertSpaceRead(space: DocSpace, user: AuthUser): Promise<void> {
    if (user.role === 'ADMIN' || space.ownerId === user.id) return;
    if (space.visibility === 'INTERNAL') return;
    const role = await this.memberRole(space.id, user.id);
    if (!role) {
      throw new ForbiddenException({ code: SPACE_ACCESS, message: '无权访问该空间' });
    }
  }

  // ---------------------------------------------------------------- 预览

  async preview(documentId: string, query: PreviewQueryDto, user: AuthUser): Promise<DocPreviewResult> {
    const document = await this.prisma.docDocument.findFirst({ where: { id: documentId } });
    if (!document) {
      throw new NotFoundException({ code: DOCUMENT_NOT_FOUND, message: '文档不存在或已删除' });
    }

    const space = await this.prisma.docSpace.findFirst({ where: { id: document.spaceId } });
    if (!space) {
      throw new NotFoundException({ code: DOCUMENT_NOT_FOUND, message: '文档不存在或已删除' });
    }
    await this.assertSpaceRead(space, user);

    const version = query.versionId
      ? await this.prisma.docVersion.findFirst({
          where: { id: query.versionId, documentId },
        })
      : document.currentVersionId
        ? await this.prisma.docVersion.findUnique({ where: { id: document.currentVersionId } })
        : null;
    if (!version) {
      throw new NotFoundException({ code: VERSION_NOT_FOUND, message: '版本不存在' });
    }

    const ext = document.ext.toLowerCase();
    const buffer = await this.blobStore.get(version.blobSha);

    if (ext === 'xlsx') {
      const parsed = parseXlsx(buffer);
      return { ext, kind: 'xlsx', sheets: parsed.sheets, degraded: parsed.degraded };
    }
    if (ext === 'pptx') {
      const parsed = parsePptx(buffer);
      return { ext, kind: 'pptx', slides: parsed.slides, degraded: parsed.degraded };
    }

    const extracted = await extractBlocks(ext, buffer);
    return {
      ext,
      kind: 'blocks',
      blocks: extracted.blocks,
      degraded: extracted.degraded,
    };
  }
}