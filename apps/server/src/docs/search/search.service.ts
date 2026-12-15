import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { paginate } from '../../common/utils/pagination.util.js';
import { BLOB_STORE, type BlobStore } from '../storage/blob-store.js';
import { extractBlocks } from '../diff/extractors/index.js';
import { folderPathOf, makeSnippet } from './text.js';
import type { ReindexDto, SearchQueryDto } from './dto/search.dto.js';

const MAX_INDEX_ROWS = 3000;
const MAX_HITS = 10;

interface IndexRow {
  spaceId: string;
  versionId: string;
  versionNo: number;
  title: string;
  ext: string;
  content: string;
  document: {
    id: string;
    name: string;
    path: string;
    ext: string;
    currentVersionNo: number;
  };
}

export interface Hit {
  versionId: string;
  versionNo: number;
  behind: number;
  isCurrent: boolean;
  snippet: string;
}

export interface SearchItem {
  documentId: string;
  spaceId: string;
  name: string;
  ext: string;
  path: string;
  folderPath: string;
  currentVersionNo: number;
  hitVersionNo: number;
  behind: number;
  isCurrent: boolean;
  snippet: string;
  hits: Hit[];
}

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(BLOB_STORE) private readonly blobStore: BlobStore,
  ) {}

  private visibilityFilter(user: AuthUser): Prisma.DocSpaceWhereInput {
    if (user.role === 'ADMIN') return {};
    return {
      OR: [
        { visibility: 'INTERNAL' },
        { ownerId: user.id },
        { members: { some: { userId: user.id } } },
      ],
    };
  }

  async search(query: SearchQueryDto, user: AuthUser) {
    const where: Prisma.DocSearchIndexWhereInput = {
      ...(query.spaceId ? { spaceId: query.spaceId } : {}),
      ...(query.ext ? { ext: query.ext.toLowerCase() } : {}),
      OR: [
        { title: { contains: query.q, mode: 'insensitive' } },
        { content: { contains: query.q, mode: 'insensitive' } },
      ],
      document: { deletedAt: null, status: 'ACTIVE' },
      space: { deletedAt: null, ...this.visibilityFilter(user) },
    };

    const rows = (await this.prisma.docSearchIndex.findMany({
      where,
      select: {
        spaceId: true,
        versionId: true,
        versionNo: true,
        title: true,
        ext: true,
        content: true,
        document: {
          select: {
            id: true,
            name: true,
            path: true,
            ext: true,
            currentVersionNo: true,
          },
        },
      },
      orderBy: [{ versionNo: 'desc' }],
      take: MAX_INDEX_ROWS,
    })) as IndexRow[];

    const grouped = new Map<string, IndexRow[]>();
    for (const row of rows) {
      const list = grouped.get(row.document.id) ?? [];
      list.push(row);
      grouped.set(row.document.id, list);
    }

    const items: SearchItem[] = [];
    for (const [documentId, versions] of grouped) {
      const current = versions[0].document.currentVersionNo;
      const usable = query.includeHistory
        ? versions
        : versions.filter((version) => version.versionNo === current);
      if (usable.length === 0) continue;

      const unique = new Map<number, IndexRow>();
      for (const version of usable) {
        if (!unique.has(version.versionNo)) unique.set(version.versionNo, version);
      }
      const ordered = [...unique.values()].sort((a, b) => b.versionNo - a.versionNo);
      const primary = ordered.find((version) => version.versionNo === current) ?? ordered[0];

      const hits: Hit[] = ordered.slice(0, MAX_HITS).map((version) => ({
        versionId: version.versionId,
        versionNo: version.versionNo,
        behind: Math.max(0, current - version.versionNo),
        isCurrent: version.versionNo === current,
        snippet: makeSnippet(version.content, query.q),
      }));

      items.push({
        documentId,
        spaceId: primary.spaceId,
        name: primary.document.name,
        ext: primary.document.ext,
        path: primary.document.path,
        folderPath: folderPathOf(primary.document.path),
        currentVersionNo: current,
        hitVersionNo: primary.versionNo,
        behind: Math.max(0, current - primary.versionNo),
        isCurrent: primary.versionNo === current,
        snippet: makeSnippet(primary.content, query.q) || primary.title,
        hits,
      });
    }

    items.sort(
      (a, b) =>
        Number(b.isCurrent) - Number(a.isCurrent) ||
        a.behind - b.behind ||
        a.name.localeCompare(b.name, 'zh'),
    );

    const start = (query.page - 1) * query.size;
    return paginate(items.slice(start, start + query.size), items.length, query.page, query.size);
  }

  /**
   * 索引重放：为历史版本补齐 doc_search_index。
   * 文本类按 utf8 提取；docx/pdf 复用对比模块的 Block 提取器。
   */
  async reindex(dto: ReindexDto, user: AuthUser) {
    const documents = await this.prisma.docDocument.findMany({
      where: {
        status: 'ACTIVE',
        ...(dto.spaceId ? { spaceId: dto.spaceId } : {}),
        space: { deletedAt: null, ...this.visibilityFilter(user) },
      },
      select: { id: true, spaceId: true, name: true, ext: true },
    });

    let scanned = 0;
    let indexed = 0;
    let skipped = 0;

    for (const document of documents) {
      const versions = await this.prisma.docVersion.findMany({
        where: { documentId: document.id },
        orderBy: { versionNo: 'asc' },
      });
      scanned += versions.length;

      for (const version of versions) {
        const existing = await this.prisma.docSearchIndex.findUnique({
          where: { versionId: version.id },
        });
        if (existing && existing.title === document.name) {
          skipped += 1;
          continue;
        }

        const buffer = await this.blobStore.get(version.blobSha);
        const { blocks } = await extractBlocks(document.ext, buffer);
        const content = blocks.map((block) => block.text).join('\n');

        await this.prisma.docSearchIndex.upsert({
          where: { versionId: version.id },
          update: { title: document.name, content },
          create: {
            spaceId: document.spaceId,
            documentId: document.id,
            versionId: version.id,
            versionNo: version.versionNo,
            title: document.name,
            ext: document.ext,
            content,
          },
        });
        indexed += 1;
      }
    }

    return { scanned, indexed, skipped };
  }
}