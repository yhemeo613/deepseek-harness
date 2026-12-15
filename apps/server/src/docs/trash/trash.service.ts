import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { DocSpace, DocSpaceMemberRole } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditContext } from '../../common/audit/audit.context.js';
import { CollabService } from '../collab/collab.service.js';
import { paginate } from '../../common/utils/pagination.util.js';
import type { ConfirmSpaceNameDto, TrashQueryDto } from './dto/trash.dto.js';

/**
 * P3-408 回收站错误码。
 *
 * HTTP 状态由 Nest 异常类型决定，body 的 code 保持 `DOCS_xxx_yyy` 约定，
 * 由全局 AllExceptionsFilter 输出到 errorCode 字段。
 */
export const TRASH_ERROR_CODES = {
  SPACE_NOT_FOUND: 'DOCS_404_SPACE_NOT_FOUND',
  SPACE_ACCESS_DENIED: 'DOCS_403_SPACE_ACCESS',
  SPACE_DISABLED: 'DOCS_409_SPACE_DISABLED',
  DOCUMENT_NOT_FOUND: 'DOCS_404_DOCUMENT_NOT_FOUND',
  NOT_IN_TRASH: 'DOCS_409_NOT_IN_TRASH',
  CONFIRM_MISMATCH: 'DOCS_409_CONFIRM_MISMATCH',
  PATH_EXISTS: 'DOCS_409_PATH_EXISTS',
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/** 恢复后返回的文档摘要字段 */
const DOCUMENT_SUMMARY_SELECT = {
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

/** 回收站列表行（raw SQL 结果） */
interface TrashListRow {
  id: string;
  spaceId: string;
  folderId: string | null;
  name: string;
  ext: string;
  path: string;
  deletedAt: Date | string;
  deletedBy: string | null;
  deletedByName: string | null;
  purgeAt: Date | string | null;
}

/** 单篇文档 raw 查询结果（含回收站字段与当前版本号） */
interface TrashDocumentRow {
  id: string;
  spaceId: string;
  folderId: string | null;
  name: string;
  ext: string;
  path: string;
  currentVersionNo: number;
  status: string;
  deletedAt: Date | string | null;
  deletedBy: string | null;
  purgeAt: Date | string | null;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function toDateOrNull(value: Date | string | null): Date | null {
  if (value === null) return null;
  return toDate(value);
}

function fileNameOf(name: string, ext: string): string {
  return `${name}.${ext}`;
}

/** 剩余保留天数：向上取整，过期不大于 0 */
export function remainingDays(purgeAt: Date | null, now: Date): number {
  if (!purgeAt) return 0;
  return Math.max(0, Math.ceil((purgeAt.getTime() - now.getTime()) / DAY_MS));
}

/**
 * 回收站服务（P3-408）。
 *
 * 关键点：
 * - 软删除扩展会过滤 `deletedAt`，回收站读写必须使用 `$queryRaw` /
 *   `$executeRaw` 并保持参数化（只允许模板插值，禁止拼接 SQL）；
 * - 恢复优先回原目录，原目录已删除则回根目录；
 * - 彻底删除先写 PURGE 流水再物理删除；`doc_activity.documentId` 外键为
 *   SET NULL，流水在文档消失后仍保留 path/name/versionNo；
 * - 到期清理只删除 `purgeAt <= now` 的文档，actor 固定为 `system`。
 */
@Injectable()
export class TrashService {
  private readonly logger = new Logger(TrashService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly collab: CollabService,
  ) {}

  // ---------------------------------------------------------------- 回收站列表

  async list(spaceId: string, query: TrashQueryDto, user: AuthUser) {
    const space = await this.getSpace(spaceId);
    await this.assertSpaceRead(space, user);

    const skip = (query.page - 1) * query.size;
    const [rows, countRows] = await Promise.all([
      this.prisma.$queryRaw<TrashListRow[]>`
        SELECT d.id,
               d."spaceId",
               d."folderId",
               d.name,
               d.ext,
               d.path,
               d."deletedAt",
               d."deletedBy",
               COALESCE(NULLIF(u.name, ''), u.email, d."deletedBy") AS "deletedByName",
               d."purgeAt"
          FROM doc_document d
          LEFT JOIN sys_user u ON u.id = d."deletedBy"
         WHERE d."spaceId" = ${spaceId}
           AND d."deletedAt" IS NOT NULL
         ORDER BY d."deletedAt" DESC, d.name ASC
         LIMIT ${query.size} OFFSET ${skip}`,
      this.prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS count
          FROM doc_document
         WHERE "spaceId" = ${spaceId}
           AND "deletedAt" IS NOT NULL`,
    ]);

    const now = new Date();
    const items = rows.map((row) => {
      const purgeAt = toDateOrNull(row.purgeAt);
      return {
        id: row.id,
        name: row.name,
        ext: row.ext,
        path: row.path,
        folderId: row.folderId,
        deletedAt: toDate(row.deletedAt),
        deletedBy: row.deletedBy,
        deletedByName: row.deletedByName ?? row.deletedBy ?? '',
        purgeAt,
        remainingDays: remainingDays(purgeAt, now),
      };
    });

    return paginate(items, countRows[0]?.count ?? 0, query.page, query.size);
  }

  // ---------------------------------------------------------------- 恢复

  /** 从回收站恢复：原目录仍在则回原目录，否则回根目录并重建 path */
  async restoreFromTrash(id: string, user: AuthUser) {
    const doc = await this.findDocument(id);
    if (!doc.deletedAt) {
      throw new ConflictException({
        code: TRASH_ERROR_CODES.NOT_IN_TRASH,
        message: '文档不在回收站中',
      });
    }
    const deletedAt = toDate(doc.deletedAt);

    const space = await this.getSpace(doc.spaceId);
    await this.assertSpaceWrite(space, user);

    try {
      const { restored, restoredToRoot } = await this.prisma.$transaction(async (tx) => {
        const folder = doc.folderId
          ? await tx.docFolder.findFirst({
              where: { id: doc.folderId, spaceId: doc.spaceId },
              select: { id: true, path: true },
            })
          : null;

        const backToRoot = !folder;
        // 目录可能在文档删除期间被重命名/移动，必须按目录当前 path 重算，
        // 不能沿用删除时的旧 doc.path。
        const path = folder
          ? `${folder.path}/${fileNameOf(doc.name, doc.ext)}`
          : fileNameOf(doc.name, doc.ext);

        const updated = await tx.docDocument.update({
          where: { id },
          data: {
            folderId: folder?.id ?? null,
            path,
            deletedAt: null,
            deletedBy: null,
            status: 'ACTIVE',
            purgeAt: null,
          },
          select: DOCUMENT_SUMMARY_SELECT,
        });

        await tx.docActivity.create({
          data: {
            spaceId: doc.spaceId,
            documentId: id,
            actorId: user.id,
            actorName: user.email,
            action: 'RESTORE',
            summary: backToRoot
              ? `从回收站恢复文档「${doc.name}」（原目录已删除，已恢复到根目录）`
              : `从回收站恢复文档「${doc.name}」`,
            detail: {
              path,
              folderId: folder?.id ?? null,
              restoredToRoot: backToRoot,
              deletedAt: deletedAt.toISOString(),
            },
          },
        });

        return { restored: updated, restoredToRoot: backToRoot };
      });

      AuditContext.set({
        targetId: id,
        before: {
          path: doc.path,
          folderId: doc.folderId,
          deletedAt: deletedAt,
        },
        after: {
          path: restored.path,
          folderId: restored.folderId,
          status: restored.status,
          restoredToRoot,
        },
      });
      await this.collab.notifyDocumentEvent({
        type: 'DOCUMENT_RESTORED',
        documentId: id,
        spaceId: doc.spaceId,
        name: doc.name,
        actorId: user.id,
        actorName: user.email,
        versionNo: doc.currentVersionNo,
      });
      return { ...restored, restoredToRoot };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({
          code: TRASH_ERROR_CODES.PATH_EXISTS,
          message: '目标位置已存在同名文档，请先重命名或移动原文档',
        });
      }
      throw error;
    }
  }

  // ---------------------------------------------------------------- 彻底删除

  /** 单篇彻底删除：二次确认空间名 + PURGE 流水 + 物理删除 */
  async purgeDocument(id: string, dto: ConfirmSpaceNameDto, user: AuthUser) {
    const doc = await this.findDocument(id);
    if (!doc.deletedAt) {
      throw new ConflictException({
        code: TRASH_ERROR_CODES.NOT_IN_TRASH,
        message: '文档不在回收站中，无法彻底删除',
      });
    }

    const space = await this.getSpace(doc.spaceId);
    await this.assertSpaceWrite(space, user);
    this.assertConfirmName(space, dto.confirmName);

    await this.prisma.$transaction(async (tx) => {
      await tx.docActivity.create({
        data: {
          spaceId: doc.spaceId,
          documentId: id,
          actorId: user.id,
          actorName: user.email,
          action: 'PURGE',
          summary: `彻底删除文档「${doc.name}」`,
          detail: {
            path: doc.path,
            name: doc.name,
            versionNo: doc.currentVersionNo,
            purgeAt: toDateOrNull(doc.purgeAt)?.toISOString() ?? null,
          },
        },
      });

      const deleted = await tx.$executeRaw`
        DELETE FROM doc_document
         WHERE id = ${id}
           AND "deletedAt" IS NOT NULL`;
      if (deleted === 0) {
        throw new ConflictException({
          code: TRASH_ERROR_CODES.NOT_IN_TRASH,
          message: '文档已不在回收站中',
        });
      }
    });

    AuditContext.set({
      targetId: id,
      before: { path: doc.path, name: doc.name, versionNo: doc.currentVersionNo },
      after: { purged: true },
    });
    return { id, purged: true };
  }

  /** 清空空间回收站：仅 OWNER/ADMIN，逐条写 PURGE 后物理删除 */
  async clearSpaceTrash(spaceId: string, dto: ConfirmSpaceNameDto, user: AuthUser) {
    const space = await this.getSpace(spaceId);
    await this.assertSpaceOwnerOrAdmin(space, user);
    this.assertConfirmName(space, dto.confirmName);

    const rows = await this.prisma.$queryRaw<TrashDocumentRow[]>`
      SELECT d.id,
             d."spaceId",
             d."folderId",
             d.name,
             d.ext,
             d.path,
             d."currentVersionNo",
             d.status,
             d."deletedAt",
             d."deletedBy",
             d."purgeAt"
        FROM doc_document d
       WHERE d."spaceId" = ${spaceId}
         AND d."deletedAt" IS NOT NULL
       ORDER BY d."deletedAt" ASC`;

    if (rows.length === 0) {
      AuditContext.set({
        targetId: spaceId,
        before: { trashCount: 0 },
        after: { purged: 0 },
      });
      return { purged: 0 };
    }

    const purged = await this.prisma.$transaction(
      async (tx) => {
        let count = 0;
        for (const doc of rows) {
          await tx.docActivity.create({
            data: {
              spaceId,
              documentId: doc.id,
              actorId: user.id,
              actorName: user.email,
              action: 'PURGE',
              summary: `清空回收站：彻底删除「${doc.name}」`,
              detail: {
                path: doc.path,
                name: doc.name,
                versionNo: doc.currentVersionNo,
              },
            },
          });
          count += await tx.$executeRaw`
            DELETE FROM doc_document
             WHERE id = ${doc.id}
               AND "spaceId" = ${spaceId}
               AND "deletedAt" IS NOT NULL`;
        }
        return count;
      },
      { timeout: 30_000 },
    );

    AuditContext.set({
      targetId: spaceId,
      before: { trashCount: rows.length },
      after: { purged },
    });
    return { purged };
  }

  // ---------------------------------------------------------------- 到期清理

  /**
   * 到期自动清理：删除 purgeAt <= now 的文档，每篇先写 PURGE 流水。
   * 不引入调度依赖，由 `POST /docs/admin/purge-expired` 手动/外部 cron 触发。
   */
  async purgeExpired(now: Date = new Date()) {
    const rows = await this.prisma.$queryRaw<TrashDocumentRow[]>`
      SELECT d.id,
             d."spaceId",
             d."folderId",
             d.name,
             d.ext,
             d.path,
             d."currentVersionNo",
             d.status,
             d."deletedAt",
             d."deletedBy",
             d."purgeAt"
        FROM doc_document d
       WHERE d."deletedAt" IS NOT NULL
         AND d."purgeAt" IS NOT NULL
         AND d."purgeAt" <= ${now}
       ORDER BY d."purgeAt" ASC`;

    if (rows.length === 0) {
      this.logger.log('回收站到期清理：无到期文档');
      AuditContext.set({
        targetId: 'purge-expired',
        after: { purged: 0, scanned: 0, failed: 0 },
      });
      return { purged: 0, scanned: 0, failed: 0 };
    }

    let purged = 0;
    let failed = 0;

    for (const doc of rows) {
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.docActivity.create({
            data: {
              spaceId: doc.spaceId,
              documentId: doc.id,
              actorId: 'system',
              actorName: 'system',
              action: 'PURGE',
              summary: `到期自动清理：彻底删除「${doc.name}」`,
              detail: {
                path: doc.path,
                name: doc.name,
                versionNo: doc.currentVersionNo,
                reason: 'expired',
              },
            },
          });
          purged += await tx.$executeRaw`
            DELETE FROM doc_document
             WHERE id = ${doc.id}
               AND "purgeAt" IS NOT NULL
               AND "purgeAt" <= ${now}`;
        });
      } catch (error) {
        failed += 1;
        this.logger.warn(
          `回收站到期清理失败 id=${doc.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    this.logger.log(
      `回收站到期清理完成：scanned=${rows.length} purged=${purged} failed=${failed}`,
    );
    AuditContext.set({
      targetId: 'purge-expired',
      before: { documentIds: rows.map((row) => row.id), now: now.toISOString() },
      after: { purged, scanned: rows.length, failed },
    });
    return { purged, scanned: rows.length, failed };
  }

  // ---------------------------------------------------------------- 内部工具

  private async getSpace(spaceId: string): Promise<DocSpace> {
    const space = await this.prisma.docSpace.findFirst({ where: { id: spaceId } });
    if (!space) {
      throw new NotFoundException({
        code: TRASH_ERROR_CODES.SPACE_NOT_FOUND,
        message: '空间不存在或已删除',
      });
    }
    return space;
  }

  /** raw 查询单篇文档（含已软删）；不存在返回 404 */
  private async findDocument(id: string): Promise<TrashDocumentRow> {
    const rows = await this.prisma.$queryRaw<TrashDocumentRow[]>`
      SELECT d.id,
             d."spaceId",
             d."folderId",
             d.name,
             d.ext,
             d.path,
             d."currentVersionNo",
             d.status,
             d."deletedAt",
             d."deletedBy",
             d."purgeAt"
        FROM doc_document d
       WHERE d.id = ${id}
       LIMIT 1`;
    const doc = rows[0];
    if (!doc) {
      throw new NotFoundException({
        code: TRASH_ERROR_CODES.DOCUMENT_NOT_FOUND,
        message: '文档不存在',
      });
    }
    return doc;
  }

  private async memberRole(
    spaceId: string,
    userId: string,
  ): Promise<DocSpaceMemberRole | null> {
    const member = await this.prisma.docSpaceMember.findUnique({
      where: { spaceId_userId: { spaceId, userId } },
      select: { role: true },
    });
    return member?.role ?? null;
  }

  /** 读权限：管理员 / 空间所有者 / 成员 / INTERNAL 空间登录用户 */
  private async assertSpaceRead(space: DocSpace, user: AuthUser): Promise<void> {
    if (user.role === 'ADMIN' || space.ownerId === user.id) return;
    if (space.visibility === 'INTERNAL') return;
    if (await this.memberRole(space.id, user.id)) return;
    throw new ForbiddenException({
      code: TRASH_ERROR_CODES.SPACE_ACCESS_DENIED,
      message: '无权访问该空间',
    });
  }

  /** 写权限：管理员 / 空间所有者 / EDITOR / OWNER；停用空间 409 */
  private async assertSpaceWrite(space: DocSpace, user: AuthUser): Promise<void> {
    if (space.status === 'DISABLED') {
      throw new ConflictException({
        code: TRASH_ERROR_CODES.SPACE_DISABLED,
        message: '空间已停用，仅可查看',
      });
    }
    if (user.role === 'ADMIN' || space.ownerId === user.id) return;
    const role = await this.memberRole(space.id, user.id);
    if (role !== 'EDITOR' && role !== 'OWNER') {
      throw new ForbiddenException({
        code: TRASH_ERROR_CODES.SPACE_ACCESS_DENIED,
        message: '无权修改该空间内容',
      });
    }
  }

  /** 空间级管理权限：仅 OWNER 或全局管理员（清空回收站） */
  private async assertSpaceOwnerOrAdmin(space: DocSpace, user: AuthUser): Promise<void> {
    if (user.role === 'ADMIN' || space.ownerId === user.id) return;
    const role = await this.memberRole(space.id, user.id);
    if (role === 'OWNER') return;
    throw new ForbiddenException({
      code: TRASH_ERROR_CODES.SPACE_ACCESS_DENIED,
      message: '仅空间 OWNER 或系统管理员可清空回收站',
    });
  }

  private assertConfirmName(space: DocSpace, confirmName: string): void {
    if (confirmName !== space.name) {
      throw new ConflictException({
        code: TRASH_ERROR_CODES.CONFIRM_MISMATCH,
        message: `空间名称不匹配，请输入「${space.name}」以确认`,
      });
    }
  }
}