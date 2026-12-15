import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type {
  DocComment,
  DocSpace,
  DocSubscriptionTarget,
} from '../../generated/prisma/client.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { paginate } from '../../common/utils/pagination.util.js';
import type {
  CommentListQueryDto,
  CreateCommentDto,
  NotificationQueryDto,
  UpdateCommentDto,
  UpsertSubscriptionDto,
} from './dto/collab.dto.js';

const SPACE_ACCESS = 'DOCS_403_SPACE_ACCESS';
const SPACE_DISABLED = 'DOCS_409_SPACE_DISABLED';

export type DocNotifyType =
  | 'VERSION_CREATED'
  | 'DOCUMENT_DELETED'
  | 'DOCUMENT_RESTORED'
  | 'COMMENT_CREATED'
  | 'COMMENT_REPLIED';

export interface DocumentEvent {
  type: DocNotifyType;
  documentId: string;
  spaceId: string;
  name: string;
  actorId: string;
  actorName: string;
  versionNo?: number;
  summary?: string;
  commentContent?: string;
}

const COMMENT_INCLUDE = {
  replies: { orderBy: { createdAt: 'asc' as const } },
} as const;

@Injectable()
export class CollabService {
  private readonly logger = new Logger(CollabService.name);

  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- 权限

  private async getSpace(spaceId: string): Promise<DocSpace> {
    const space = await this.prisma.docSpace.findFirst({ where: { id: spaceId } });
    if (!space) throw new NotFoundException('空间不存在');
    return space;
  }

  private async getDocument(documentId: string) {
    const document = await this.prisma.docDocument.findFirst({
      where: { id: documentId },
      select: { id: true, spaceId: true, name: true, path: true },
    });
    if (!document) throw new NotFoundException('文档不存在或已删除');
    return document;
  }

  private async memberRole(spaceId: string, userId: string): Promise<string | null> {
    const member = await this.prisma.docSpaceMember.findUnique({
      where: { spaceId_userId: { spaceId, userId } },
    });
    return member?.role ?? null;
  }

  private async assertSpaceRead(space: DocSpace, user: AuthUser): Promise<void> {
    if (user.role === 'ADMIN' || space.ownerId === user.id) return;
    if (space.visibility === 'INTERNAL') return;
    if (await this.memberRole(space.id, user.id)) return;
    throw new ForbiddenException({ code: SPACE_ACCESS, message: '无权访问该空间' });
  }

  private async assertOwnerOrAdmin(space: DocSpace, user: AuthUser): Promise<void> {
    if (user.role === 'ADMIN' || space.ownerId === user.id) return;
    if ((await this.memberRole(space.id, user.id)) === 'OWNER') return;
    throw new ForbiddenException({ code: SPACE_ACCESS, message: '仅空间 OWNER 或管理员可执行' });
  }

  // ---------------------------------------------------------------- 评论

  async listComments(documentId: string, query: CommentListQueryDto, user: AuthUser) {
    const document = await this.getDocument(documentId);
    const space = await this.getSpace(document.spaceId);
    await this.assertSpaceRead(space, user);

    const where = { documentId, parentId: null };
    const [items, total] = await Promise.all([
      this.prisma.docComment.findMany({
        where,
        include: COMMENT_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.size,
        take: query.size,
      }),
      this.prisma.docComment.count({ where }),
    ]);
    return paginate(items, total, query.page, query.size);
  }

  async createComment(documentId: string, dto: CreateCommentDto, user: AuthUser) {
    const document = await this.getDocument(documentId);
    const space = await this.getSpace(document.spaceId);
    await this.assertSpaceRead(space, user);

    let parent: DocComment | null = null;
    if (dto.parentId) {
      parent = await this.prisma.docComment.findFirst({
        where: { id: dto.parentId, documentId },
      });
      if (!parent) throw new NotFoundException('要回复的评论不存在');
      if (parent.parentId) {
        throw new BadRequestException({ code: 'DOCS_400_COMMENT_DEPTH', message: '只支持一级回复' });
      }
    }

    const comment = await this.prisma.docComment.create({
      data: {
        documentId,
        parentId: parent?.id ?? null,
        versionNo: dto.versionNo ?? null,
        anchor:
          dto.anchor === undefined || dto.anchor === null
            ? undefined
            : (dto.anchor as Prisma.InputJsonValue),
        content: dto.content,
        authorId: user.id,
        authorName: user.email,
      },
      include: COMMENT_INCLUDE,
    });

    await this.notifyComment(document, comment, parent, user);
    return comment;
  }

  async updateComment(commentId: string, dto: UpdateCommentDto, user: AuthUser) {
    const comment = await this.prisma.docComment.findFirst({ where: { id: commentId } });
    if (!comment) throw new NotFoundException('评论不存在');
    const space = await this.getSpace((await this.getDocument(comment.documentId)).spaceId);

    const isAuthor = comment.authorId === user.id;
    const isOwner = user.role === 'ADMIN' || space.ownerId === user.id;
    if (dto.content !== undefined && !isAuthor) {
      throw new ForbiddenException({ code: SPACE_ACCESS, message: '只能编辑自己的评论' });
    }
    if (dto.resolved !== undefined && !isAuthor && !isOwner) {
      throw new ForbiddenException({ code: SPACE_ACCESS, message: '无权解决该评论' });
    }

    return this.prisma.docComment.update({
      where: { id: commentId },
      data: {
        ...(dto.content !== undefined ? { content: dto.content } : {}),
        ...(dto.resolved !== undefined ? { resolved: dto.resolved } : {}),
      },
      include: COMMENT_INCLUDE,
    });
  }

  async removeComment(commentId: string, user: AuthUser) {
    const comment = await this.prisma.docComment.findFirst({ where: { id: commentId } });
    if (!comment) throw new NotFoundException('评论不存在');
    const space = await this.getSpace((await this.getDocument(comment.documentId)).spaceId);

    const isAuthor = comment.authorId === user.id;
    const isOwner = user.role === 'ADMIN' || space.ownerId === user.id;
    if (!isAuthor && !isOwner) {
      throw new ForbiddenException({ code: SPACE_ACCESS, message: '只能删除自己的评论' });
    }
    await this.prisma.docComment.delete({ where: { id: commentId } });
    return { id: commentId, deleted: true };
  }

  // ---------------------------------------------------------------- 订阅

  private async validateTarget(
    targetType: DocSubscriptionTarget,
    targetId: string,
    user: AuthUser,
  ): Promise<void> {
    if (targetType === 'SPACE') {
      const space = await this.getSpace(targetId);
      await this.assertSpaceRead(space, user);
      if (space.status === 'DISABLED') {
        throw new ForbiddenException({ code: SPACE_DISABLED, message: '空间已停用' });
      }
      return;
    }
    const document = await this.getDocument(targetId);
    const space = await this.getSpace(document.spaceId);
    await this.assertSpaceRead(space, user);
  }

  async upsertSubscription(dto: UpsertSubscriptionDto, user: AuthUser) {
    await this.validateTarget(dto.targetType, dto.targetId, user);
    return this.prisma.docSubscription.upsert({
      where: {
        userId_targetType_targetId: {
          userId: user.id,
          targetType: dto.targetType,
          targetId: dto.targetId,
        },
      },
      update: {},
      create: { userId: user.id, targetType: dto.targetType, targetId: dto.targetId },
    });
  }

  async removeSubscription(
    targetType: DocSubscriptionTarget,
    targetId: string,
    user: AuthUser,
  ) {
    const result = await this.prisma.docSubscription.deleteMany({
      where: { userId: user.id, targetType, targetId },
    });
    return { removed: result.count };
  }

  async subscriptionStatus(
    targetType: DocSubscriptionTarget,
    targetId: string,
    user: AuthUser,
  ) {
    const found = await this.prisma.docSubscription.findUnique({
      where: {
        userId_targetType_targetId: { userId: user.id, targetType, targetId },
      },
      select: { id: true },
    });
    return { subscribed: Boolean(found) };
  }

  // ---------------------------------------------------------------- 通知

  private async subscriberIds(documentId: string, spaceId: string): Promise<string[]> {
    const rows = await this.prisma.docSubscription.findMany({
      where: {
        OR: [
          { targetType: 'DOCUMENT', targetId: documentId },
          { targetType: 'SPACE', targetId: spaceId },
        ],
      },
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }

  /** 通知失败只告警，不影响版本/文档主流程 */
  async notifyDocumentEvent(event: DocumentEvent): Promise<void> {
    try {
      const ids = await this.subscriberIds(event.documentId, event.spaceId);
      const recipients = [...new Set(ids)].filter((id) => id !== event.actorId);
      if (recipients.length === 0) return;

      const meta = this.eventNotification(event);
      await this.prisma.docNotification.createMany({
        data: recipients.map((userId) => ({
          userId,
          type: event.type,
          title: meta.title,
          body: meta.body,
          documentId: event.documentId,
          spaceId: event.spaceId,
        })),
      });
    } catch (error) {
      this.logger.warn(
        `通知写入失败（不影响业务）: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async notifyComment(
    document: { id: string; spaceId: string; name: string },
    comment: DocComment,
    parent: DocComment | null,
    user: AuthUser,
  ): Promise<void> {
    try {
      const ids = await this.subscriberIds(document.id, document.spaceId);
      if (parent?.authorId) ids.push(parent.authorId);
      const recipients = [...new Set(ids)].filter((id) => id !== user.id);
      if (recipients.length === 0) return;

      const isReply = Boolean(parent);
      const title = isReply
        ? `《${document.name}》有人回复了评论`
        : `《${document.name}》有新评论`;
      const body = `${user.email}：${comment.content.slice(0, 120)}`;
      await this.prisma.docNotification.createMany({
        data: recipients.map((userId) => ({
          userId,
          type: isReply ? 'COMMENT_REPLIED' : 'COMMENT_CREATED',
          title,
          body,
          documentId: document.id,
          spaceId: document.spaceId,
        })),
      });
    } catch (error) {
      this.logger.warn(
        `评论通知写入失败（不影响评论）: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private eventNotification(event: DocumentEvent): { title: string; body: string } {
    switch (event.type) {
      case 'VERSION_CREATED':
        return {
          title: `《${event.name}》有新版本 V${event.versionNo ?? '?'}`,
          body: `${event.actorName} 保存了 V${event.versionNo ?? '?'}${
            event.summary ? `：${event.summary}` : ''
          }`,
        };
      case 'DOCUMENT_DELETED':
        return {
          title: `《${event.name}》已移入回收站`,
          body: `${event.actorName} 删除了文档`,
        };
      case 'DOCUMENT_RESTORED':
        return {
          title: `《${event.name}》已恢复`,
          body: `${event.actorName} 恢复了文档`,
        };
      case 'COMMENT_CREATED':
        return {
          title: `《${event.name}》有新评论`,
          body: `${event.actorName}：${event.commentContent ?? ''}`,
        };
      case 'COMMENT_REPLIED':
      default:
        return {
          title: `《${event.name}》有人回复了评论`,
          body: `${event.actorName}：${event.commentContent ?? ''}`,
        };
    }
  }

  async listNotifications(query: NotificationQueryDto, user: AuthUser) {
    const where = {
      userId: user.id,
      ...(query.unreadOnly ? { readAt: null } : {}),
    };
    const [items, total, unreadCount] = await Promise.all([
      this.prisma.docNotification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.size,
        take: query.size,
      }),
      this.prisma.docNotification.count({ where }),
      this.prisma.docNotification.count({ where: { userId: user.id, readAt: null } }),
    ]);
    return { ...paginate(items, total, query.page, query.size), unreadCount };
  }

  async markNotificationRead(id: string, user: AuthUser) {
    const result = await this.prisma.docNotification.updateMany({
      where: { id, userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    if (result.count === 0) {
      const exists = await this.prisma.docNotification.findFirst({
        where: { id, userId: user.id },
      });
      if (!exists) throw new NotFoundException('通知不存在');
    }
    return { id, read: true };
  }

  async markAllNotificationsRead(user: AuthUser) {
    const result = await this.prisma.docNotification.updateMany({
      where: { userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: result.count };
  }
}