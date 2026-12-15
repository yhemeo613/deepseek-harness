import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { softDelete } from '../../common/prisma/soft-delete.js';
import { AuditContext } from '../../common/audit/audit.context.js';
import type { AuthUser } from '../../auth/auth.types.js';
import type {
  DocActivityAction,
  DocDocument,
  DocFolder,
} from '../../generated/prisma/client.js';
import type {
  CreateFolderDto,
  ListFoldersQueryDto,
  TreeQueryDto,
  UpdateFolderDto,
} from '../dto/spaces.dto.js';
import { DOCS_ERROR_CODES, isUniqueConstraintError } from './error.util.js';
import { SpacesService } from './spaces.service.js';

/** 目录移动/重命名后受影响的统计 */
export type FolderMutationResult = DocFolder & {
  affectedFolders: number;
  affectedDocuments: number;
};

/**
 * 目录树服务。
 *
 * - 目录树懒加载：按 parentId 取当前层；
 * - path 为空间内物化全路径（根目录 path = name）；
 * - 移动/重命名时批量重算自身、后代目录以及其下文档的 path，并逐文档写活动流水；
 * - 删除仅允许空目录（无子目录、无活跃文档）。
 *
 * TODO(P3-409): 接入 docs:folder:read / docs:folder:create / docs:folder:update /
 * docs:folder:delete 权限码（本工单先做空间可见性与成员校验）。
 */
@Injectable()
export class FoldersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly spacesService: SpacesService,
  ) {}

  /** 当前层目录列表（懒加载） */
  async list(
    spaceId: string,
    query: ListFoldersQueryDto,
    user: AuthUser,
  ): Promise<DocFolder[]> {
    await this.spacesService.requireSpaceAccess(spaceId, user, 'read');

    return this.prisma.docFolder.findMany({
      where: { spaceId, parentId: query.parentId ?? null },
      orderBy: [{ sort: 'asc' }, { name: 'asc' }],
    });
  }

  /** 新建空目录：path = 父 path + '/' + name（根目录即 name） */
  async create(
    spaceId: string,
    dto: CreateFolderDto,
    user: AuthUser,
  ): Promise<DocFolder> {
    await this.spacesService.requireSpaceAccess(spaceId, user, 'write');

    const parent = dto.parentId
      ? await this.loadParent(dto.parentId, spaceId)
      : null;
    const path = parent ? `${parent.path}/${dto.name}` : dto.name;

    await this.assertPathFree(spaceId, path);

    try {
      const created = await this.prisma.docFolder.create({
        data: {
          spaceId,
          parentId: parent?.id ?? null,
          name: dto.name,
          path,
          sort: dto.sort ?? 0,
          createdBy: user.id,
        },
      });
      AuditContext.set({ targetId: created.id, after: { path: created.path, name: created.name } });
      return created;
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: DOCS_ERROR_CODES.FOLDER_EXISTS,
          message: `目录「${path}」已存在`,
        });
      }
      throw error;
    }
  }

  /**
   * 重命名 / 移动目录：
   * 1. 校验目标父目录同空间、未删除、非自身后代；
   * 2. 重算自身与全部后代目录 path；
   * 3. 同步重算其下文档 path；
   * 4. 每条受影响文档写一条 MOVE / RENAME 活动。
   */
  async update(
    id: string,
    dto: UpdateFolderDto,
    user: AuthUser,
  ): Promise<FolderMutationResult> {
    const folder = await this.loadFolder(id);
    await this.spacesService.requireSpaceAccess(folder.spaceId, user, 'write');

    const newName = dto.name ?? folder.name;
    const newParentId =
      dto.parentId !== undefined ? dto.parentId : folder.parentId;

    let newParent: DocFolder | null = null;
    if (newParentId) {
      if (newParentId === id) {
        throw this.cycleError();
      }
      newParent = await this.loadParent(newParentId, folder.spaceId);
      // 物化路径前缀即后代判断，避免额外递归查询
      if (
        newParent.path === folder.path ||
        newParent.path.startsWith(`${folder.path}/`)
      ) {
        throw this.cycleError();
      }
    }

    const newPath = newParent ? `${newParent.path}/${newName}` : newName;
    const parentChanged = newParentId !== folder.parentId;

    // 名称与父目录都未实际变化：直接返回，不产生活动流水
    if (newPath === folder.path && !parentChanged) {
      return { ...folder, affectedFolders: 0, affectedDocuments: 0 };
    }

    await this.assertPathFree(folder.spaceId, newPath, id);

    const oldPath = folder.path;
    const action: DocActivityAction = parentChanged ? 'MOVE' : 'RENAME';
    const actionLabel = parentChanged ? '目录移动' : '目录重命名';

    try {
      return await this.prisma.$transaction(async (tx) => {
        // 后代目录按物化路径前缀批量定位（不含自身）
        const descendants = await tx.docFolder.findMany({
          where: {
            spaceId: folder.spaceId,
            path: { startsWith: `${oldPath}/` },
          },
          select: { id: true, path: true },
        });

        const updated = await tx.docFolder.update({
          where: { id },
          data: { name: newName, parentId: newParentId, path: newPath },
        });

        for (const child of descendants) {
          await tx.docFolder.update({
            where: { id: child.id },
            data: { path: newPath + child.path.slice(oldPath.length) },
          });
        }

        // 文档 path 形如 <folderPath>/<fileName>，同前缀重写
        const documents: Pick<DocDocument, 'id' | 'path'>[] =
          await tx.docDocument.findMany({
            where: {
              spaceId: folder.spaceId,
              path: { startsWith: `${oldPath}/` },
            },
            select: { id: true, path: true },
          });

        for (const document of documents) {
          await tx.docDocument.update({
            where: { id: document.id },
            data: { path: newPath + document.path.slice(oldPath.length) },
          });
        }

        if (documents.length > 0) {
          await tx.docActivity.createMany({
            data: documents.map((document) => ({
              spaceId: folder.spaceId,
              documentId: document.id,
              actorId: user.id,
              actorName: user.email,
              action,
              summary: `${actionLabel}：目录 ${oldPath} → ${newPath}`,
              detail: {
                source: 'folder',
                folderId: folder.id,
                folderFromPath: oldPath,
                folderToPath: newPath,
                documentFromPath: document.path,
                documentToPath: newPath + document.path.slice(oldPath.length),
              },
            })),
          });
        }

        AuditContext.set({
          targetId: id,
          before: { path: oldPath, name: folder.name, parentId: folder.parentId },
          after: { path: newPath, name: newName, parentId: newParentId, affectedDocuments: documents.length },
        });
        return {
          ...updated,
          affectedFolders: descendants.length + 1,
          affectedDocuments: documents.length,
        };
      });
    } catch (error) {
      // 并发移动/重命名撞上部分唯一索引时转 409
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: DOCS_ERROR_CODES.FOLDER_EXISTS,
          message: `目录「${newPath}」已存在`,
        });
      }
      throw error;
    }
  }

  /** 删除空目录（无子目录且无活跃文档），软删除 */
  async remove(id: string, user: AuthUser): Promise<{ id: string }> {
    const folder = await this.loadFolder(id);
    await this.spacesService.requireSpaceAccess(folder.spaceId, user, 'write');

    const [childFolders, documents] = await Promise.all([
      this.prisma.docFolder.count({
        where: { spaceId: folder.spaceId, parentId: id },
      }),
      this.prisma.docDocument.count({
        where: {
          spaceId: folder.spaceId,
          folderId: id,
          status: 'ACTIVE',
        },
      }),
    ]);

    if (childFolders > 0 || documents > 0) {
      throw new ConflictException({
        code: DOCS_ERROR_CODES.FOLDER_NOT_EMPTY,
        message: `目录非空：子目录 ${childFolders} 个、活跃文档 ${documents} 篇，请先清空`,
      });
    }

    await softDelete(this.prisma.docFolder, id, user.id);
    AuditContext.set({
      targetId: id,
      before: { path: folder.path, name: folder.name },
      after: { deleted: true },
    });
    return { id };
  }

  /** 当前层目录 + 文档（供前端树懒加载，不返回正文） */
  async tree(spaceId: string, query: TreeQueryDto, user: AuthUser) {
    await this.spacesService.requireSpaceAccess(spaceId, user, 'read');

    const folderId = query.folderId ?? null;
    if (folderId) {
      await this.loadFolderInSpace(folderId, spaceId);
    }

    const [folders, documents] = await Promise.all([
      this.prisma.docFolder.findMany({
        where: { spaceId, parentId: folderId },
        orderBy: [{ sort: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.docDocument.findMany({
        where: { spaceId, folderId, status: 'ACTIVE' },
        select: {
          id: true,
          name: true,
          ext: true,
          currentVersionNo: true,
          updatedAt: true,
        },
        orderBy: [{ name: 'asc' }],
      }),
    ]);

    return { spaceId, folderId, folders, documents };
  }

  private async loadFolder(id: string): Promise<DocFolder> {
    const folder = await this.prisma.docFolder.findUnique({ where: { id } });
    if (!folder) {
      throw new NotFoundException({
        code: DOCS_ERROR_CODES.FOLDER_NOT_FOUND,
        message: '目录不存在或已删除',
      });
    }
    return folder;
  }

  private async loadFolderInSpace(
    id: string,
    spaceId: string,
  ): Promise<DocFolder> {
    const folder = await this.prisma.docFolder.findFirst({
      where: { id, spaceId },
    });
    if (!folder) {
      throw new NotFoundException({
        code: DOCS_ERROR_CODES.FOLDER_NOT_FOUND,
        message: '目录不存在、已删除或不属于该空间',
      });
    }
    return folder;
  }

  /** 父目录必须同空间且未删除（软删除扩展自动过滤 deletedAt） */
  private async loadParent(parentId: string, spaceId: string): Promise<DocFolder> {
    const parent = await this.prisma.docFolder.findFirst({
      where: { id: parentId, spaceId },
    });
    if (!parent) {
      throw new ConflictException({
        code: DOCS_ERROR_CODES.FOLDER_PARENT_INVALID,
        message: '父目录不存在、已删除或不属于该空间',
      });
    }
    return parent;
  }

  /** 同一空间内活跃路径唯一（排除自身） */
  private async assertPathFree(
    spaceId: string,
    path: string,
    excludeId?: string,
  ): Promise<void> {
    const duplicated = await this.prisma.docFolder.findFirst({
      where: {
        spaceId,
        path,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (duplicated) {
      throw new ConflictException({
        code: DOCS_ERROR_CODES.FOLDER_EXISTS,
        message: `目录「${path}」已存在`,
      });
    }
  }

  private cycleError(): ConflictException {
    return new ConflictException({
      code: DOCS_ERROR_CODES.FOLDER_CYCLE,
      message: '不能把目录移动到自身或其子目录下',
    });
  }
}