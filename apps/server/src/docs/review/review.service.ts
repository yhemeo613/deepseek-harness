import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { DocReview, DocSpace, DocSpaceMemberRole } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditContext } from '../../common/audit/audit.context.js';
import type {
  ApproveReviewDto,
  CreateReviewDto,
  RejectReviewDto,
} from './dto/review.dto.js';

const SPACE_ACCESS = 'DOCS_403_SPACE_ACCESS';
const REVIEW_PENDING = 'DOCS_409_REVIEW_PENDING';
const REVIEW_STATUS = 'DOCS_409_REVIEW_STATUS';

const REVIEW_DOCUMENT_SELECT = {
  id: true,
  spaceId: true,
  name: true,
  currentVersionId: true,
  currentVersionNo: true,
} as const;

type ReviewDocument = {
  id: string;
  spaceId: string;
  name: string;
  currentVersionId: string | null;
  currentVersionNo: number;
};

/** DocActivity.summary 上限 500，驳回意见最长 1000，避免超长意见写库失败 */
function truncateSummary(summary: string): string {
  return summary.length > 500 ? `${summary.slice(0, 499)}…` : summary;
}

/**
 * 评审流：提交 → 评审 → 发布。
 *
 * 评审只记录某个版本的结论，不生成新版本；评审记录与文档时间线同事务落库。
 * 权限以 docs:review:* 为准，数据范围复用空间读权限（ADMIN / owner / INTERNAL 用户）。
 */
@Injectable()
export class ReviewService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- 权限

  private async getDocument(documentId: string): Promise<ReviewDocument> {
    const document = await this.prisma.docDocument.findFirst({
      where: { id: documentId },
      select: REVIEW_DOCUMENT_SELECT,
    });
    if (!document) throw new NotFoundException('文档不存在或已删除');
    return document;
  }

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

  // ---------------------------------------------------------------- 提交评审

  async submit(
    documentId: string,
    dto: CreateReviewDto,
    user: AuthUser,
  ): Promise<DocReview> {
    const document = await this.getDocument(documentId);
    const space = await this.getSpace(document.spaceId);
    await this.assertSpaceRead(space, user);

    const version = await this.resolveVersion(document, dto.versionId);
    const pending = await this.prisma.docReview.findFirst({
      where: { documentId, versionId: version.id, status: 'SUBMITTED' },
    });
    if (pending) {
      throw new ConflictException({
        code: REVIEW_PENDING,
        message: `V${version.versionNo} 已有待评审记录，请等待评审结论`,
      });
    }

    const review = await this.prisma.$transaction(async (tx) => {
      const created = await tx.docReview.create({
        data: {
          documentId,
          versionId: version.id,
          versionNo: version.versionNo,
          submitterId: user.id,
          submitterName: user.email,
          status: 'SUBMITTED',
          comment: dto.comment ?? null,
        },
      });
      await tx.docActivity.create({
        data: {
          spaceId: document.spaceId,
          documentId,
          actorId: user.id,
          actorName: user.email,
          action: 'UPDATE',
          summary: `提交评审 V${version.versionNo}`,
          detail: {
            reviewId: created.id,
            status: created.status,
            versionNo: version.versionNo,
          },
        },
      });
      return created;
    });

    AuditContext.set({
      targetId: review.id,
      after: {
        documentId,
        versionId: version.id,
        versionNo: version.versionNo,
        status: review.status,
      },
    });
    return review;
  }

  /** versionId 缺省取当前版本；显式传入时必须是该文档的版本 */
  private async resolveVersion(
    document: ReviewDocument,
    versionId?: string,
  ): Promise<{ id: string; versionNo: number }> {
    if (versionId) {
      const version = await this.prisma.docVersion.findFirst({
        where: { id: versionId, documentId: document.id },
        select: { id: true, versionNo: true },
      });
      if (!version) throw new NotFoundException('版本不存在或不属于该文档');
      return version;
    }
    if (!document.currentVersionId) {
      throw new NotFoundException('文档还没有可评审的版本');
    }
    const current = await this.prisma.docVersion.findUnique({
      where: { id: document.currentVersionId },
      select: { id: true, versionNo: true },
    });
    if (!current) throw new NotFoundException('当前版本不存在');
    return current;
  }

  // ---------------------------------------------------------------- 查询

  async list(documentId: string, user: AuthUser): Promise<DocReview[]> {
    const document = await this.getDocument(documentId);
    const space = await this.getSpace(document.spaceId);
    await this.assertSpaceRead(space, user);

    return this.prisma.docReview.findMany({
      where: { documentId },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ---------------------------------------------------------------- 评审结论

  async approve(
    reviewId: string,
    dto: ApproveReviewDto,
    user: AuthUser,
  ): Promise<DocReview> {
    return this.conclude(reviewId, 'APPROVED', dto.comment, user);
  }

  async reject(
    reviewId: string,
    dto: RejectReviewDto,
    user: AuthUser,
  ): Promise<DocReview> {
    return this.conclude(reviewId, 'REJECTED', dto.comment, user);
  }

  private async conclude(
    reviewId: string,
    status: 'APPROVED' | 'REJECTED',
    comment: string | undefined,
    user: AuthUser,
  ): Promise<DocReview> {
    const review = await this.prisma.docReview.findFirst({ where: { id: reviewId } });
    if (!review) throw new NotFoundException('评审记录不存在');

    const document = await this.getDocument(review.documentId);
    const space = await this.getSpace(document.spaceId);
    await this.assertSpaceRead(space, user);

    if (review.status !== 'SUBMITTED') {
      throw new ConflictException({
        code: REVIEW_STATUS,
        message: '该评审已结束，不能重复处理',
      });
    }

    const summary =
      status === 'APPROVED'
        ? `评审通过 V${review.versionNo}`
        : `评审驳回 V${review.versionNo}：${comment ?? ''}`;

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.docReview.update({
        where: { id: reviewId },
        data: {
          status,
          reviewerId: user.id,
          reviewerName: user.email,
          comment: comment ?? review.comment,
          reviewedAt: new Date(),
        },
      });
      await tx.docActivity.create({
        data: {
          spaceId: document.spaceId,
          documentId: review.documentId,
          actorId: user.id,
          actorName: user.email,
          action: 'UPDATE',
          summary: truncateSummary(summary),
          detail: {
            reviewId,
            status,
            versionNo: review.versionNo,
            comment: comment ?? null,
          },
        },
      });
      return row;
    });

    AuditContext.set({
      targetId: reviewId,
      before: { status: review.status },
      after: {
        status,
        versionNo: review.versionNo,
        reviewerId: user.id,
        comment: comment ?? null,
      },
    });
    return updated;
  }
}