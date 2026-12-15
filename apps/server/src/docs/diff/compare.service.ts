import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { DocSpace } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { BLOB_STORE, type BlobStore } from '../storage/blob-store.js';
import { EXTRACTOR_VERSION, extractBlocks } from './extractors/index.js';
import { diffBlocks, summarize } from './diff.js';
import type { Block, BlockType, CompareResult, ExtractResult } from './diff.types.js';
import type { CompareQueryDto } from './dto/compare.dto.js';

const DOCUMENT_NOT_FOUND = 'DOCS_404_DOCUMENT_NOT_FOUND';
const VERSION_NOT_FOUND = 'DOCS_404_VERSION_NOT_FOUND';
const SAME_VERSION = 'DOCS_409_COMPARE_SAME_VERSION';
const SPACE_ACCESS = 'DOCS_403_SPACE_ACCESS';

const BLOCK_TYPES: readonly BlockType[] = ['heading', 'paragraph', 'list', 'table'];

interface VersionRow {
  id: string;
  documentId: string;
  versionNo: number;
  blobSha: string;
  authorName: string;
  createdAt: Date;
}

interface LoadedBlocks extends ExtractResult {
  cached: boolean;
}

/** 校验缓存 meta 形状，脏数据一律视为未命中。 */
function parseArtifactMeta(meta: Prisma.JsonValue | null | undefined): ExtractResult | null {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  const record = meta as Record<string, unknown>;
  if (!Array.isArray(record.blocks)) return null;

  const blocks: Block[] = [];
  for (const item of record.blocks) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const block = item as Record<string, unknown>;
    if (typeof block.text !== 'string' || !BLOCK_TYPES.includes(block.type as BlockType)) {
      return null;
    }
    const parsed: Block = { type: block.type as BlockType, text: block.text };
    if (typeof block.level === 'number') parsed.level = block.level;
    if (typeof block.sheet === 'string') parsed.sheet = block.sheet;
    if (typeof block.row === 'number') parsed.row = block.row;
    if (typeof block.slide === 'number') parsed.slide = block.slide;
    blocks.push(parsed);
  }
  return { blocks, degraded: record.degraded === true };
}

function toStoredBlocks(blocks: Block[]): Prisma.InputJsonValue {
  return blocks.map((block) => {
    const stored: Record<string, string | number> = { type: block.type, text: block.text };
    if (block.level !== undefined) stored.level = block.level;
    if (block.sheet !== undefined) stored.sheet = block.sheet;
    if (block.row !== undefined) stored.row = block.row;
    if (block.slide !== undefined) stored.slide = block.slide;
    return stored;
  }) as Prisma.InputJsonValue;
}

function versionRef(version: VersionRow) {
  return {
    id: version.id,
    versionNo: version.versionNo,
    authorName: version.authorName,
    createdAt: version.createdAt,
  };
}

@Injectable()
export class CompareService {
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

  /** 与文档详情一致的读权限：ADMIN / 空间所有者 / INTERNAL 登录用户 / 成员。 */
  private async assertSpaceRead(space: DocSpace, user: AuthUser): Promise<void> {
    if (user.role === 'ADMIN' || space.ownerId === user.id) return;
    if (space.visibility === 'INTERNAL') return;
    const role = await this.memberRole(space.id, user.id);
    if (!role) {
      throw new ForbiddenException({ code: SPACE_ACCESS, message: '无权访问该空间' });
    }
  }

  // ---------------------------------------------------------------- 缓存

  private async artifactFor(
    blobSha: string,
    ext: string,
  ): Promise<LoadedBlocks> {
    const cached = await this.prisma.docArtifact.findUnique({
      where: {
        blobSha_kind_extractorVersion: {
          blobSha,
          kind: 'AST',
          extractorVersion: EXTRACTOR_VERSION,
        },
      },
    });
    const parsed = parseArtifactMeta(cached?.meta);
    if (parsed) return { ...parsed, cached: true };

    const buffer = await this.blobStore.get(blobSha);
    const extracted = await extractBlocks(ext, buffer);
    await this.prisma.docArtifact.upsert({
      where: {
        blobSha_kind_extractorVersion: {
          blobSha,
          kind: 'AST',
          extractorVersion: EXTRACTOR_VERSION,
        },
      },
      update: { meta: { blocks: toStoredBlocks(extracted.blocks), degraded: extracted.degraded } },
      create: {
        blobSha,
        kind: 'AST',
        extractorVersion: EXTRACTOR_VERSION,
        meta: { blocks: toStoredBlocks(extracted.blocks), degraded: extracted.degraded },
      },
    });
    return { ...extracted, cached: false };
  }

  // ---------------------------------------------------------------- 对比

  async compare(
    documentId: string,
    query: CompareQueryDto,
    user: AuthUser,
  ): Promise<CompareResult> {
    const document = await this.prisma.docDocument.findFirst({ where: { id: documentId } });
    if (!document) {
      throw new NotFoundException({ code: DOCUMENT_NOT_FOUND, message: '文档不存在或已删除' });
    }

    const space = await this.prisma.docSpace.findFirst({ where: { id: document.spaceId } });
    if (!space) {
      throw new NotFoundException({ code: DOCUMENT_NOT_FOUND, message: '文档不存在或已删除' });
    }
    await this.assertSpaceRead(space, user);

    const toVersion = query.to
      ? await this.prisma.docVersion.findFirst({
          where: { id: query.to, documentId },
        })
      : document.currentVersionId
        ? await this.prisma.docVersion.findUnique({ where: { id: document.currentVersionId } })
        : null;
    if (!toVersion || toVersion.documentId !== documentId) {
      throw new NotFoundException({ code: VERSION_NOT_FOUND, message: '目标版本不存在' });
    }

    const fromVersion = query.from
      ? await this.prisma.docVersion.findFirst({
          where: { id: query.from, documentId },
        })
      : await this.prisma.docVersion.findFirst({
          where: { documentId, versionNo: toVersion.versionNo - 1 },
        });
    if (!fromVersion) {
      throw new NotFoundException({ code: VERSION_NOT_FOUND, message: '起始版本不存在' });
    }

    if (fromVersion.id === toVersion.id) {
      throw new ConflictException({ code: SAME_VERSION, message: '不能对比同一个版本' });
    }

    const [oldSide, newSide] = await Promise.all([
      this.artifactFor(fromVersion.blobSha, document.ext),
      this.artifactFor(toVersion.blobSha, document.ext),
    ]);

    const changes = diffBlocks(oldSide.blocks, newSide.blocks);

    return {
      from: versionRef(fromVersion),
      to: versionRef(toVersion),
      summary: summarize(changes),
      changes,
      cached: oldSide.cached && newSide.cached,
      degraded: oldSide.degraded || newSide.degraded,
    };
  }
}