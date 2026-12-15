import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { Audit } from '../../common/audit/audit.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { CollabService } from './collab.service.js';
import {
  commentListQuerySchema,
  createCommentSchema,
  notificationQuerySchema,
  subscriptionStatusQuerySchema,
  updateCommentSchema,
  upsertSubscriptionSchema,
  type CommentListQueryDto,
  type CreateCommentDto,
  type NotificationQueryDto,
  type SubscriptionStatusQueryDto,
  type UpdateCommentDto,
  type UpsertSubscriptionDto,
} from './dto/collab.dto.js';

@ApiTags('docs/comments')
@ApiBearerAuth()
@Controller('docs/documents/:documentId/comments')
export class DocCommentsController {
  constructor(private readonly collab: CollabService) {}

  @Get()
  @RequirePerms('docs:comment:read')
  @ApiOperation({ summary: '文档评论列表（一级评论 + 回复）' })
  list(
    @Param('documentId') documentId: string,
    @Query(new ZodValidationPipe(commentListQuerySchema)) query: CommentListQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.collab.listComments(documentId, query, user);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('docs:comment:create')
  @Audit({ module: 'docs:comment', action: 'create', targetType: 'doc_comment' })
  @ApiOperation({ summary: '发表评论 / 回复（不进入版本）' })
  create(
    @Param('documentId') documentId: string,
    @Body(new ZodValidationPipe(createCommentSchema)) dto: CreateCommentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.collab.createComment(documentId, dto, user);
  }
}

@ApiTags('docs/comments')
@ApiBearerAuth()
@Controller('docs/comments')
export class DocCommentController {
  constructor(private readonly collab: CollabService) {}

  @Patch(':id')
  @RequirePerms('docs:comment:create')
  @Audit({ module: 'docs:comment', action: 'update', targetType: 'doc_comment' })
  @ApiOperation({ summary: '编辑评论 / 标记已解决' })
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCommentSchema)) dto: UpdateCommentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.collab.updateComment(id, dto, user);
  }

  @Delete(':id')
  @RequirePerms('docs:comment:delete')
  @Audit({ module: 'docs:comment', action: 'delete', targetType: 'doc_comment' })
  @ApiOperation({ summary: '删除评论（作者或空间 OWNER/管理员）' })
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.collab.removeComment(id, user);
  }
}

@ApiTags('docs/subscriptions')
@ApiBearerAuth()
@Controller('docs/subscriptions')
export class DocSubscriptionsController {
  constructor(private readonly collab: CollabService) {}

  @Get('status')
  @RequirePerms('docs:subscription:manage')
  @ApiOperation({ summary: '查询是否已订阅空间/文档' })
  status(
    @Query(new ZodValidationPipe(subscriptionStatusQuerySchema))
    query: SubscriptionStatusQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.collab.subscriptionStatus(query.targetType, query.targetId, user);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('docs:subscription:manage')
  @Audit({ module: 'docs:subscription', action: 'subscribe', targetType: 'doc_subscription' })
  @ApiOperation({ summary: '订阅空间或文档' })
  subscribe(
    @Body(new ZodValidationPipe(upsertSubscriptionSchema)) dto: UpsertSubscriptionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.collab.upsertSubscription(dto, user);
  }

  @Delete()
  @RequirePerms('docs:subscription:manage')
  @Audit({ module: 'docs:subscription', action: 'unsubscribe', targetType: 'doc_subscription' })
  @ApiOperation({ summary: '取消订阅空间或文档' })
  unsubscribe(
    @Query(new ZodValidationPipe(subscriptionStatusQuerySchema))
    query: SubscriptionStatusQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.collab.removeSubscription(query.targetType, query.targetId, user);
  }
}

@ApiTags('docs/notifications')
@ApiBearerAuth()
@Controller('docs/notifications')
export class DocNotificationsController {
  constructor(private readonly collab: CollabService) {}

  @Get()
  @RequirePerms('docs:notification:read')
  @ApiOperation({ summary: '我的通知（可只看未读）' })
  list(
    @Query(new ZodValidationPipe(notificationQuerySchema)) query: NotificationQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.collab.listNotifications(query, user);
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  @RequirePerms('docs:notification:read')
  @ApiOperation({ summary: '全部标记已读' })
  markAll(@CurrentUser() user: AuthUser) {
    return this.collab.markAllNotificationsRead(user);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  @RequirePerms('docs:notification:read')
  @ApiOperation({ summary: '标记单条通知已读' })
  markRead(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.collab.markNotificationRead(id, user);
  }
}