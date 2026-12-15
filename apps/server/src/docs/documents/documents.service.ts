import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client.js';
import type { DocSpace, DocSpaceMemberRole } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditContext } from '../../common/audit/audit.context.js';
import { paginate } from '../../common/utils/pagination.util.js';
import { htmlToText } from '../search/text.js';
import { extractBlocks } from '../diff/extractors/index.js';
import { diffBlocks } from '../diff/diff.js';
import { buildChangeSummary, type ChangeSummary } from './change-summary.js';
import { CollabService } from '../collab/collab.service.js';
import { BLOB_STORE, type BlobStore } from '../storage/blob-store.js';
import { isDocsUploadExt } from './upload.constants.js';
import type {
  CreateDocumentDto,
  DocumentDetailQueryDto,
  ListDocumentsQueryDto,
  ListVersionsQueryDto,
  RestoreVersionDto,
  SaveVersionDto,
  UpdateDocumentDto,
  UploadDocumentDto,
  UploadVersionDto,
} from './dto/documents.dto.js';

const VERSION_CONFLICT = 'DOCS_409_VERSION_CONFLICT';
const DUPLICATE_CONTENT = 'DOCS_409_DUPLICATE_CONTENT';
const PATH_EXISTS = 'DOCS_409_PATH_EXISTS';
const SPACE_DISABLED = 'DOCS_409_SPACE_DISABLED';
const SPACE_ACCESS = 'DOCS_403_SPACE_ACCESS';
const FILE_TYPE = 'DOCS_400_FILE_TYPE';
const FILE_EMPTY = 'DOCS_400_FILE_EMPTY';
const DOC_NAME_INVALID = 'DOCS_400_NAME';
const EXT_MISMATCH = 'DOCS_409_EXT_MISMATCH';
const TRASH_RETENTION_DAYS = 30;

const DOC_SUMMARY_SELECT = {
  id: true,
  spaceId: true,
  folderId: true,
  path: true,
  name: true,
  ext: true,
  currentVersionId: true,
  currentVersionNo: true,
  size: true,
  ownerId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.DocDocumentSelect;

type DocumentSummary = Prisma.DocDocumentGetPayload<{ select: typeof DOC_SUMMARY_SELECT }>;

function sha256(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function joinPath(folderPath: string | null | undefined, fileName: string): string {
  return folderPath ? `${folderPath}/${fileName}` : fileName;
}

function fileNameOf(name: string, ext: string): string {
  return `${name}.${ext}`;
}

/** 控制器只关心上传文件的必要元数据；与 Express.Multer.File 结构兼容，便于单测。 */
export interface UploadedDocumentFile {
  originalname: string;
  buffer: Buffer;
}

/** 取原始文件名（去掉浏览器可能带上的路径），同时防目录穿越。 */
function baseNameOf(originalName: string): string {
  const normalized = originalName.replace(/\\/g, '/');
  const segments = normalized.split('/');
  return segments[segments.length - 1] ?? '';
}

/** 上传扩展名：最后一个点之后并小写；无扩展名返回空串。 */
function uploadExtOf(originalName: string): string {
  const base = baseNameOf(originalName);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/** 文档名候选：去掉扩展名的原始文件名。 */
function nameFromUpload(originalName: string): string {
  const base = baseNameOf(originalName);
  const dot = base.lastIndexOf('.');
  return (dot > 0 ? base.slice(0, dot) : base).trim();
}

/** 与 DTO 的 documentNameSchema 同一规则；服务层被直接调用时也要守住。 */
function assertDocumentName(name: string): void {
  const invalid =
    !name ||
    name.length > 255 ||
    /[/\\:*?"<>|]/.test(name) ||
    [...name].some((char) => char.charCodeAt(0) < 32);
  if (invalid) {
    throw new BadRequestException({
      code: DOC_NAME_INVALID,
      message: '文档名不能为空或包含 / \\ : * ? " < > | 及控制字符',
    });
  }
}

function contentTypeOf(ext: string): string {
  switch (ext.toLowerCase()) {
    case 'html':
      return 'text/html; charset=utf-8';
    case 'md':
      return 'text/markdown; charset=utf-8';
    case 'txt':
      return 'text/plain; charset=utf-8';
    case 'pdf':
      return 'application/pdf';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    default:
      return 'application/octet-stream';
  }
}

function isTextExt(ext: string): boolean {
  return ['html', 'md', 'txt'].includes(ext.toLowerCase());
}

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(BLOB_STORE) private readonly blobStore: BlobStore,
    private readonly collab: CollabService,
  ) {}

  // ---------------------------------------------------------------- 空间与权限

  private async getSpace(spaceId: string): Promise<DocSpace> {
    const space = await this.prisma.docSpace.findFirst({ where: { id: spaceId } });
    if (!space) throw new NotFoundException('空间不存在');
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

  /** 读权限：管理员 / 空间所有者 / 成员 / INTERNAL 空间的登录用户 */
  private async assertSpaceRead(space: DocSpace, user: AuthUser): Promise<void> {
    if (user.role === 'ADMIN' || space.ownerId === user.id) return;
    if (space.visibility === 'INTERNAL') return;
    const role = await this.memberRole(space.id, user.id);
    if (!role) {
      throw new ForbiddenException({ code: SPACE_ACCESS, message: '无权访问该空间' });
    }
  }

  /** 写权限：管理员 / 空间所有者 / EDITOR / OWNER；停用空间只读 */
  private async assertSpaceWrite(space: DocSpace, user: AuthUser): Promise<void> {
    if (space.status === 'DISABLED') {
      throw new ConflictException({ code: SPACE_DISABLED, message: '空间已停用，仅可查看' });
    }
    if (user.role === 'ADMIN' || space.ownerId === user.id) return;
    const role = await this.memberRole(space.id, user.id);
    if (role !== 'EDITOR' && role !== 'OWNER') {
      throw new ForbiddenException({ code: SPACE_ACCESS, message: '无编辑权限' });
    }
  }

  // ---------------------------------------------------------------- 查询

  private async findDocumentOrThrow(id: string): Promise<DocumentSummary> {
    const doc = await this.prisma.docDocument.findFirst({
      where: { id },
      select: DOC_SUMMARY_SELECT,
    });
    if (!doc) throw new NotFoundException('文档不存在或已删除');
    return doc;
  }

  private async loadFolder(
    spaceId: string,
    folderId: string | null | undefined,
  ): Promise<{ id: string; path: string } | null> {
    if (!folderId) return null;
    const folder = await this.prisma.docFolder.findFirst({
      where: { id: folderId, spaceId },
      select: { id: true, path: true },
    });
    if (!folder) throw new NotFoundException('目录不存在');
    return folder;
  }

  async list(spaceId: string, query: ListDocumentsQueryDto, user: AuthUser) {
    const space = await this.getSpace(spaceId);
    await this.assertSpaceRead(space, user);

    // folderId 缺省表示根目录（与前端工作台语义一致）；需要跨目录搜索时由上层另开搜索接口
    const where: Prisma.DocDocumentWhereInput = {
      spaceId,
      folderId: query.folderId ?? null,
      ...(query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {}),
    };
    const skip = (query.page - 1) * query.size;
    const [items, total] = await Promise.all([
      this.prisma.docDocument.findMany({
        where,
        select: DOC_SUMMARY_SELECT,
        orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }],
        skip,
        take: query.size,
      }),
      this.prisma.docDocument.count({ where }),
    ]);
    return paginate(items, total, query.page, query.size);
  }

  async getById(id: string, query: DocumentDetailQueryDto, user: AuthUser) {
    const doc = await this.findDocumentOrThrow(id);
    const space = await this.getSpace(doc.spaceId);
    await this.assertSpaceRead(space, user);

    const version = query.versionId
      ? await this.prisma.docVersion.findFirst({
          where: { id: query.versionId, documentId: id },
        })
      : doc.currentVersionId
        ? await this.prisma.docVersion.findUnique({ where: { id: doc.currentVersionId } })
        : null;

    if (query.versionId && !version) {
      throw new NotFoundException('版本不存在');
    }

    let content: string | null = null;
    let encoding: 'utf8' | 'base64' = 'utf8';
    if (version) {
      const buffer = await this.blobStore.get(version.blobSha);
      if (isTextExt(doc.ext)) {
        content = buffer.toString('utf8');
      } else {
        content = buffer.toString('base64');
        encoding = 'base64';
      }
    }

    return { ...doc, version, content, encoding };
  }

  async listVersions(id: string, query: ListVersionsQueryDto, user: AuthUser) {
    const doc = await this.findDocumentOrThrow(id);
    const space = await this.getSpace(doc.spaceId);
    await this.assertSpaceRead(space, user);

    const where = { documentId: id };
    const [items, total] = await Promise.all([
      this.prisma.docVersion.findMany({
        where,
        orderBy: { versionNo: 'desc' },
        skip: (query.page - 1) * query.size,
        take: query.size,
      }),
      this.prisma.docVersion.count({ where }),
    ]);
    return paginate(items, total, query.page, query.size);
  }

  // ---------------------------------------------------------------- 创建 / 编辑

  async create(spaceId: string, dto: CreateDocumentDto, user: AuthUser) {
    const space = await this.getSpace(spaceId);
    await this.assertSpaceWrite(space, user);

    const folder = await this.loadFolder(spaceId, dto.folderId ?? null);
    const ext = 'html';
    const path = joinPath(folder?.path, fileNameOf(dto.name, ext));
    const content = dto.content ?? '';
    const buffer = Buffer.from(content, 'utf8');
    const sha = sha256(buffer);
    const size = buffer.byteLength;

    let createStat: ChangeSummary | null = null;
    try {
      const { blocks } = await extractBlocks(ext, buffer);
      createStat = {
        added: blocks.length,
        removed: 0,
        modified: 0,
        unchanged: 0,
        summary: `新建文档，共 ${blocks.length} 个内容块`,
      };
    } catch {
      // 解析失败不影响保存，摘要缺省
    }

    await this.blobStore.put(sha, buffer, contentTypeOf(ext));

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        await tx.docBlob.upsert({
          where: { sha },
          update: { refCount: { increment: 1 } },
          create: { sha, size, mimeType: contentTypeOf(ext), refCount: 1 },
        });

        const doc = await tx.docDocument.create({
          data: {
            spaceId,
            folderId: folder?.id ?? null,
            path,
            name: dto.name,
            ext,
            size,
            ownerId: user.id,
            currentVersionNo: 0,
          },
          select: DOC_SUMMARY_SELECT,
        });

        const version = await tx.docVersion.create({
          data: {
            documentId: doc.id,
            versionNo: 1,
            blobSha: sha,
            size,
            message: dto.message ?? '新建文档',
            authorId: user.id,
            authorName: user.email,
            action: 'CREATE',
            changeStat: this.changeStatJson(createStat),
          },
        });

        await tx.docSearchIndex.create({
          data: {
            spaceId,
            documentId: doc.id,
            versionId: version.id,
            versionNo: 1,
            title: dto.name,
            ext,
            content: htmlToText(content),
          },
        });

        const updated = await tx.docDocument.update({
          where: { id: doc.id },
          data: { currentVersionId: version.id, currentVersionNo: 1 },
          select: DOC_SUMMARY_SELECT,
        });

        await tx.docActivity.create({
          data: {
            spaceId,
            documentId: doc.id,
            actorId: user.id,
            actorName: user.email,
            action: 'CREATE',
            summary: `新建文档 V1${createStat ? `：${createStat.summary}` : ''}`,
            detail: { path, name: dto.name, size, changeStat: this.changeStatJson(createStat) },
          },
        });

        return updated;
      });

      AuditContext.set({
        targetId: created.id,
        after: { path: created.path, name: created.name, currentVersionNo: 1 },
      });
      await this.collab.notifyDocumentEvent({
        type: 'VERSION_CREATED',
        documentId: created.id,
        spaceId,
        name: dto.name,
        actorId: user.id,
        actorName: user.email,
        versionNo: 1,
        summary: createStat?.summary,
      });
      return this.getById(created.id, {}, user);
    } catch (error) {
      this.rethrowUnique(error, PATH_EXISTS, '同目录下已存在同名文档');
    }
  }

  /** 上传文件作为新文档：落 blob、生成 V1（action=UPLOAD）并建检索索引 */
  async uploadDocument(
    spaceId: string,
    file: UploadedDocumentFile | undefined,
    dto: UploadDocumentDto,
    user: AuthUser,
  ) {
    const space = await this.getSpace(spaceId);
    await this.assertSpaceWrite(space, user);

    const upload = this.readUpload(file);
    const name = (dto.name ?? nameFromUpload(upload.originalName)).trim();
    assertDocumentName(name);

    const folder = await this.loadFolder(spaceId, dto.folderId ?? null);
    const path = joinPath(folder?.path, fileNameOf(name, upload.ext));
    const indexText = await this.extractIndexText(upload.ext, upload.buffer);

    await this.blobStore.put(upload.sha, upload.buffer, contentTypeOf(upload.ext));

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        await tx.docBlob.upsert({
          where: { sha: upload.sha },
          update: { refCount: { increment: 1 } },
          create: {
            sha: upload.sha,
            size: upload.size,
            mimeType: contentTypeOf(upload.ext),
            refCount: 1,
          },
        });

        const doc = await tx.docDocument.create({
          data: {
            spaceId,
            folderId: folder?.id ?? null,
            path,
            name,
            ext: upload.ext,
            size: upload.size,
            ownerId: user.id,
            currentVersionNo: 0,
          },
          select: DOC_SUMMARY_SELECT,
        });

        const version = await tx.docVersion.create({
          data: {
            documentId: doc.id,
            versionNo: 1,
            blobSha: upload.sha,
            size: upload.size,
            message: dto.message ?? '上传文档',
            authorId: user.id,
            authorName: user.email,
            action: 'UPLOAD',
          },
        });

        await tx.docSearchIndex.create({
          data: {
            spaceId,
            documentId: doc.id,
            versionId: version.id,
            versionNo: 1,
            title: name,
            ext: upload.ext,
            content: indexText,
          },
        });

        const updated = await tx.docDocument.update({
          where: { id: doc.id },
          data: { currentVersionId: version.id, currentVersionNo: 1 },
          select: DOC_SUMMARY_SELECT,
        });

        await tx.docActivity.create({
          data: {
            spaceId,
            documentId: doc.id,
            actorId: user.id,
            actorName: user.email,
            action: 'CREATE',
            summary: '上传文档 V1',
            detail: { path, name, ext: upload.ext, size: upload.size, blobSha: upload.sha },
          },
        });

        return updated;
      });

      AuditContext.set({
        targetId: created.id,
        after: {
          path: created.path,
          name: created.name,
          ext: upload.ext,
          size: upload.size,
          currentVersionNo: 1,
          blobSha: upload.sha,
        },
      });
      await this.collab.notifyDocumentEvent({
        type: 'VERSION_CREATED',
        documentId: created.id,
        spaceId,
        name,
        actorId: user.id,
        actorName: user.email,
        versionNo: 1,
        summary: '上传文档',
      });
      return this.getById(created.id, {}, user);
    } catch (error) {
      this.rethrowUnique(error, PATH_EXISTS, '同目录下已存在同名文档');
    }
  }

  async update(id: string, dto: UpdateDocumentDto, user: AuthUser) {
    const doc = await this.findDocumentOrThrow(id);
    const space = await this.getSpace(doc.spaceId);
    await this.assertSpaceWrite(space, user);

    const targetFolder =
      dto.folderId !== undefined
        ? await this.loadFolder(doc.spaceId, dto.folderId)
        : await this.loadFolder(doc.spaceId, doc.folderId);
    const name = dto.name ?? doc.name;
    const path = joinPath(targetFolder?.path, fileNameOf(name, doc.ext));
    const targetFolderId = targetFolder?.id ?? null;

    const moved = targetFolderId !== (doc.folderId ?? null);
    const renamed = name !== doc.name;
    if (!moved && !renamed) return doc;

    const action = moved ? 'MOVE' : 'RENAME';
    const summary = moved
      ? renamed
        ? `移动并重命名为 ${name}`
        : `移动到 ${targetFolder?.path ?? '根目录'}`
      : `重命名为 ${name}`;

    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const row = await tx.docDocument.update({
          where: { id },
          data: { name, folderId: targetFolderId, path },
          select: DOC_SUMMARY_SELECT,
        });
        if (renamed) {
          await tx.docSearchIndex.updateMany({
            where: { documentId: id },
            data: { title: name },
          });
        }
        await tx.docActivity.create({
          data: {
            spaceId: doc.spaceId,
            documentId: id,
            actorId: user.id,
            actorName: user.email,
            action,
            summary,
            detail: {
              from: { path: doc.path, folderId: doc.folderId, name: doc.name },
              to: { path, folderId: targetFolderId, name },
            },
          },
        });
        return row;
      });
      AuditContext.set({
        targetId: id,
        before: { path: doc.path, name: doc.name, folderId: doc.folderId },
        after: { path: updated.path, name: updated.name, folderId: updated.folderId },
      });
      return updated;
    } catch (error) {
      this.rethrowUnique(error, PATH_EXISTS, '目标目录下已存在同名文档');
    }
  }

  async remove(id: string, user: AuthUser) {
    const doc = await this.findDocumentOrThrow(id);
    const space = await this.getSpace(doc.spaceId);
    await this.assertSpaceWrite(space, user);

    const now = new Date();
    const purgeAt = new Date(now.getTime() + TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);

    await this.prisma.$transaction(async (tx) => {
      await tx.docDocument.update({
        where: { id },
        data: {
          deletedAt: now,
          deletedBy: user.id,
          status: 'DELETED',
          purgeAt,
        },
      });
      await tx.docActivity.create({
        data: {
          spaceId: doc.spaceId,
          documentId: id,
          actorId: user.id,
          actorName: user.email,
          action: 'DELETE',
          summary: `删除文档「${doc.name}」`,
          detail: { path: doc.path, folderId: doc.folderId, purgeAt: purgeAt.toISOString() },
        },
      });
    });

    AuditContext.set({
      targetId: id,
      before: { path: doc.path, name: doc.name, status: doc.status },
      after: { status: 'DELETED', deletedAt: now, purgeAt },
    });
    await this.collab.notifyDocumentEvent({
      type: 'DOCUMENT_DELETED',
      documentId: id,
      spaceId: doc.spaceId,
      name: doc.name,
      actorId: user.id,
      actorName: user.email,
      versionNo: doc.currentVersionNo,
    });
    return { id, deletedAt: now, purgeAt };
  }

  // ---------------------------------------------------------------- 版本

  async saveVersion(id: string, dto: SaveVersionDto, user: AuthUser) {
    const doc = await this.findDocumentOrThrow(id);
    if (doc.currentVersionId !== dto.baseVersionId) {
      throw new ConflictException({
        code: VERSION_CONFLICT,
        message: '文档已被他人更新，请刷新后对比再保存',
      });
    }

    const space = await this.getSpace(doc.spaceId);
    await this.assertSpaceWrite(space, user);

    const current = doc.currentVersionId
      ? await this.prisma.docVersion.findUnique({ where: { id: doc.currentVersionId } })
      : null;
    if (!current) throw new ConflictException({ code: VERSION_CONFLICT, message: '当前版本不存在' });

    const buffer = Buffer.from(dto.content, 'utf8');
    const sha = sha256(buffer);
    if (sha === current.blobSha) {
      throw new ConflictException({ code: DUPLICATE_CONTENT, message: '内容与当前版本相同' });
    }

    const size = buffer.byteLength;
    const nextNo = doc.currentVersionNo + 1;

    let changeStat: ChangeSummary | null = null;
    try {
      const currentBuffer = await this.blobStore.get(current.blobSha);
      const [oldSide, newSide] = await Promise.all([
        extractBlocks(doc.ext, currentBuffer),
        extractBlocks(doc.ext, buffer),
      ]);
      changeStat = buildChangeSummary(diffBlocks(oldSide.blocks, newSide.blocks));
    } catch {
      // 对比失败不阻断保存，摘要缺省
    }

    await this.blobStore.put(sha, buffer, contentTypeOf(doc.ext));

    try {
      const version = await this.prisma.$transaction(async (tx) => {
        await tx.docBlob.upsert({
          where: { sha },
          update: { refCount: { increment: 1 } },
          create: { sha, size, mimeType: contentTypeOf(doc.ext), refCount: 1 },
        });

        const row = await tx.docVersion.create({
          data: {
            documentId: id,
            versionNo: nextNo,
            blobSha: sha,
            size,
            message: dto.message ?? '',
            authorId: user.id,
            authorName: user.email,
            action: 'UPDATE',
            changeStat: this.changeStatJson(changeStat),
          },
        });

        await tx.docSearchIndex.create({
          data: {
            spaceId: doc.spaceId,
            documentId: id,
            versionId: row.id,
            versionNo: nextNo,
            title: doc.name,
            ext: doc.ext,
            content: htmlToText(dto.content),
          },
        });

        // 乐观锁：只有 currentVersionId 仍等于客户端基线时才前进
        const updated = await tx.docDocument.updateMany({
          where: { id, currentVersionId: dto.baseVersionId },
          data: { currentVersionId: row.id, currentVersionNo: nextNo, size },
        });
        if (updated.count === 0) {
          throw new ConflictException({
            code: VERSION_CONFLICT,
            message: '文档已被他人更新，请刷新后对比再保存',
          });
        }

        await tx.docActivity.create({
          data: {
            spaceId: doc.spaceId,
            documentId: id,
            actorId: user.id,
            actorName: user.email,
            action: 'UPDATE',
            summary: `保存版本 V${nextNo}${changeStat ? `：${changeStat.summary}` : ''}`,
            detail: { versionNo: nextNo, size, message: dto.message ?? '', changeStat: this.changeStatJson(changeStat) },
          },
        });
        return row;
      });

      AuditContext.set({
        targetId: id,
        after: {
          versionNo: version.versionNo,
          blobSha: version.blobSha,
          message: version.message,
          summary: changeStat?.summary ?? null,
        },
      });
      await this.collab.notifyDocumentEvent({
        type: 'VERSION_CREATED',
        documentId: id,
        spaceId: doc.spaceId,
        name: doc.name,
        actorId: user.id,
        actorName: user.email,
        versionNo: version.versionNo,
        summary: changeStat?.summary,
      });
      return version;
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      this.rethrowUnique(error, VERSION_CONFLICT, '版本已被他人更新，请刷新后重试');
    }
  }

  /** 上传文件作为新版本：扩展名必须与文档一致，baseVersionId 做乐观锁 */
  async uploadVersion(
    id: string,
    file: UploadedDocumentFile | undefined,
    dto: UploadVersionDto,
    user: AuthUser,
  ) {
    const doc = await this.findDocumentOrThrow(id);
    const space = await this.getSpace(doc.spaceId);
    await this.assertSpaceWrite(space, user);

    if (doc.currentVersionId !== dto.baseVersionId) {
      throw new ConflictException({
        code: VERSION_CONFLICT,
        message: '文档已被他人更新，请刷新后重试',
      });
    }

    const upload = this.readUpload(file);
    if (upload.ext !== doc.ext.toLowerCase()) {
      throw new ConflictException({
        code: EXT_MISMATCH,
        message: `新版本文件类型必须为 .${doc.ext}`,
      });
    }

    const current = doc.currentVersionId
      ? await this.prisma.docVersion.findUnique({ where: { id: doc.currentVersionId } })
      : null;
    if (!current) {
      throw new ConflictException({ code: VERSION_CONFLICT, message: '当前版本不存在' });
    }
    if (current.blobSha === upload.sha) {
      throw new ConflictException({ code: DUPLICATE_CONTENT, message: '内容与当前版本相同' });
    }

    const nextNo = doc.currentVersionNo + 1;
    const indexText = await this.extractIndexText(doc.ext, upload.buffer);

    await this.blobStore.put(upload.sha, upload.buffer, contentTypeOf(doc.ext));

    try {
      const version = await this.prisma.$transaction(async (tx) => {
        await tx.docBlob.upsert({
          where: { sha: upload.sha },
          update: { refCount: { increment: 1 } },
          create: {
            sha: upload.sha,
            size: upload.size,
            mimeType: contentTypeOf(doc.ext),
            refCount: 1,
          },
        });

        const row = await tx.docVersion.create({
          data: {
            documentId: id,
            versionNo: nextNo,
            blobSha: upload.sha,
            size: upload.size,
            message: dto.message ?? '',
            authorId: user.id,
            authorName: user.email,
            action: 'UPLOAD',
          },
        });

        await tx.docSearchIndex.create({
          data: {
            spaceId: doc.spaceId,
            documentId: id,
            versionId: row.id,
            versionNo: nextNo,
            title: doc.name,
            ext: doc.ext,
            content: indexText,
          },
        });

        // 乐观锁：只有 currentVersionId 仍等于客户端基线时才前进
        const updated = await tx.docDocument.updateMany({
          where: { id, currentVersionId: dto.baseVersionId },
          data: { currentVersionId: row.id, currentVersionNo: nextNo, size: upload.size },
        });
        if (updated.count === 0) {
          throw new ConflictException({
            code: VERSION_CONFLICT,
            message: '文档已被他人更新，请刷新后重试',
          });
        }

        await tx.docActivity.create({
          data: {
            spaceId: doc.spaceId,
            documentId: id,
            actorId: user.id,
            actorName: user.email,
            action: 'UPDATE',
            summary: `上传新版本 V${nextNo}`,
            detail: { versionNo: nextNo, ext: doc.ext, size: upload.size, blobSha: upload.sha },
          },
        });
        return row;
      });

      AuditContext.set({
        targetId: version.id,
        after: {
          documentId: id,
          versionNo: version.versionNo,
          blobSha: version.blobSha,
          size: version.size,
        },
      });
      await this.collab.notifyDocumentEvent({
        type: 'VERSION_CREATED',
        documentId: id,
        spaceId: doc.spaceId,
        name: doc.name,
        actorId: user.id,
        actorName: user.email,
        versionNo: version.versionNo,
        summary: `上传新版本 V${version.versionNo}`,
      });
      return version;
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      this.rethrowUnique(error, VERSION_CONFLICT, '版本已被他人更新，请刷新后重试');
    }
  }

  async restoreVersion(id: string, dto: RestoreVersionDto, user: AuthUser) {
    const doc = await this.findDocumentOrThrow(id);
    if (doc.currentVersionId !== dto.baseVersionId) {
      throw new ConflictException({ code: VERSION_CONFLICT, message: '文档已被他人更新，请刷新后重试' });
    }
    const space = await this.getSpace(doc.spaceId);
    await this.assertSpaceWrite(space, user);

    const source = await this.prisma.docVersion.findFirst({
      where: { id: dto.versionId, documentId: id },
    });
    if (!source) throw new NotFoundException('要恢复的版本不存在');

    const nextNo = doc.currentVersionNo + 1;
    const message = dto.message ?? `恢复至 V${source.versionNo}`;

    // 恢复的正文与源版本一致：优先复用索引，旧版本未建索引时从 blob 现取
    const sourceIndex = await this.prisma.docSearchIndex.findUnique({
      where: { versionId: source.id },
    });
    let sourceText = sourceIndex?.content ?? '';
    if (!sourceText && isTextExt(doc.ext)) {
      const buffer = await this.blobStore.get(source.blobSha);
      sourceText = htmlToText(buffer.toString('utf8'));
    }

    const version = await this.prisma.$transaction(async (tx) => {
      await tx.docBlob.update({
        where: { sha: source.blobSha },
        data: { refCount: { increment: 1 } },
      });

const row = await tx.docVersion.create({
          data: {
            documentId: id,
            versionNo: nextNo,
            blobSha: source.blobSha,
            size: source.size,
            message,
            authorId: user.id,
            authorName: user.email,
            action: 'RESTORE',
          },
        });

        await tx.docSearchIndex.create({
          data: {
            spaceId: doc.spaceId,
            documentId: id,
            versionId: row.id,
            versionNo: nextNo,
            title: doc.name,
            ext: doc.ext,
            content: sourceText,
          },
        });

        const updated = await tx.docDocument.updateMany({
        where: { id, currentVersionId: dto.baseVersionId },
        data: {
          currentVersionId: row.id,
          currentVersionNo: nextNo,
          size: source.size,
        },
      });
      if (updated.count === 0) {
        throw new ConflictException({ code: VERSION_CONFLICT, message: '文档已被他人更新，请刷新后重试' });
      }

      await tx.docActivity.create({
        data: {
          spaceId: doc.spaceId,
          documentId: id,
          actorId: user.id,
          actorName: user.email,
          action: 'RESTORE',
          summary: `恢复至 V${source.versionNo}（生成 V${nextNo}）`,
          detail: { fromVersionNo: source.versionNo, versionNo: nextNo },
        },
      });
      return row;
    });

    AuditContext.set({
      targetId: id,
      after: {
        versionNo: version.versionNo,
        restoredFrom: source.versionNo,
        blobSha: version.blobSha,
      },
    });
    await this.collab.notifyDocumentEvent({
      type: 'VERSION_CREATED',
      documentId: id,
      spaceId: doc.spaceId,
      name: doc.name,
      actorId: user.id,
      actorName: user.email,
      versionNo: version.versionNo,
      summary: `恢复至 V${source.versionNo}`,
    });
    return version;
  }

  async download(
    id: string,
    versionId: string | undefined,
    user: AuthUser,
  ): Promise<{
    buffer: Buffer;
    filename: string;
    contentType: string;
    versionId: string;
    versionNo: number;
  }> {
    const doc = await this.findDocumentOrThrow(id);
    const space = await this.getSpace(doc.spaceId);
    await this.assertSpaceRead(space, user);

    const version = versionId
      ? await this.prisma.docVersion.findFirst({ where: { id: versionId, documentId: id } })
      : doc.currentVersionId
        ? await this.prisma.docVersion.findUnique({ where: { id: doc.currentVersionId } })
        : null;
    if (!version) throw new NotFoundException('版本不存在');

    const buffer = await this.blobStore.get(version.blobSha);
    return {
      buffer,
      filename: fileNameOf(doc.name, doc.ext),
      contentType: contentTypeOf(doc.ext),
      versionId: version.id,
      versionNo: version.versionNo,
    };
  }

  // ---------------------------------------------------------------- 内部工具

  /** 校验 multipart 文件并计算内容哈希；扩展名白名单之外一律 400 */
  private readUpload(file: UploadedDocumentFile | undefined): {
    originalName: string;
    ext: string;
    buffer: Buffer;
    size: number;
    sha: string;
  } {
    if (!file?.buffer || file.buffer.byteLength === 0) {
      throw new BadRequestException({
        code: FILE_EMPTY,
        message: '请使用 file 字段上传非空文件',
      });
    }
    const ext = uploadExtOf(file.originalname);
    if (!isDocsUploadExt(ext)) {
      throw new BadRequestException({
        code: FILE_TYPE,
        message: '仅支持 docx / pdf / xlsx / pptx / md / txt / html 文件',
      });
    }
    return {
      originalName: file.originalname,
      ext,
      buffer: file.buffer,
      size: file.buffer.byteLength,
      sha: sha256(file.buffer),
    };
  }

  /** 检索正文：块提取尽力而为，失败或格式不支持时退化为空字符串 */
  private async extractIndexText(ext: string, buffer: Buffer): Promise<string> {
    try {
      const { blocks } = await extractBlocks(ext, buffer);
      return blocks
        .map((block) => block.text)
        .join('\n')
        .trim();
    } catch {
      return '';
    }
  }

  private changeStatJson(stat: ChangeSummary | null): Prisma.InputJsonValue {
    if (!stat) return {};
    return {
      added: stat.added,
      removed: stat.removed,
      modified: stat.modified,
      unchanged: stat.unchanged,
      summary: stat.summary,
    };
  }

  private rethrowUnique(error: unknown, code: string, message: string): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException({ code, message });
    }
    throw error;
  }
}