import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { Audit } from '../../common/audit/audit.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { zodToOpenApi } from '../../common/utils/zod-openapi.util.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { ReviewService } from './review.service.js';
import {
  approveReviewSchema,
  createReviewSchema,
  rejectReviewSchema,
  type ApproveReviewDto,
  type CreateReviewDto,
  type RejectReviewDto,
} from './dto/review.dto.js';

@ApiTags('docs/reviews')
@ApiBearerAuth()
@Controller('docs')
export class ReviewController {
  constructor(private readonly reviewService: ReviewService) {}

  @Post('documents/:id/reviews')
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('docs:review:submit')
  @Audit({ module: 'docs:review', action: 'submit', targetType: 'doc_review' })
  @ApiOperation({ summary: '提交版本评审（缺省当前版本；同一版本仅允许一条待评审）' })
  @ApiBody({ schema: zodToOpenApi(createReviewSchema) })
  submit(
    @Param('id') documentId: string,
    @Body(new ZodValidationPipe(createReviewSchema)) dto: CreateReviewDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviewService.submit(documentId, dto, user);
  }

  @Get('documents/:id/reviews')
  @RequirePerms('docs:review:read')
  @ApiOperation({ summary: '文档评审记录（按提交时间倒序）' })
  list(@Param('id') documentId: string, @CurrentUser() user: AuthUser) {
    return this.reviewService.list(documentId, user);
  }

  @Post('reviews/:id/approve')
  @RequirePerms('docs:review:approve')
  @Audit({ module: 'docs:review', action: 'approve', targetType: 'doc_review' })
  @ApiOperation({ summary: '评审通过（仅待评审状态可流转）' })
  @ApiBody({ schema: zodToOpenApi(approveReviewSchema) })
  approve(
    @Param('id') reviewId: string,
    @Body(new ZodValidationPipe(approveReviewSchema)) dto: ApproveReviewDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviewService.approve(reviewId, dto, user);
  }

  @Post('reviews/:id/reject')
  @RequirePerms('docs:review:approve')
  @Audit({ module: 'docs:review', action: 'reject', targetType: 'doc_review' })
  @ApiOperation({ summary: '评审驳回（必须填写意见）' })
  @ApiBody({ schema: zodToOpenApi(rejectReviewSchema) })
  reject(
    @Param('id') reviewId: string,
    @Body(new ZodValidationPipe(rejectReviewSchema)) dto: RejectReviewDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviewService.reject(reviewId, dto, user);
  }
}