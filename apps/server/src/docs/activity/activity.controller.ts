import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { ActivityService } from './activity.service.js';
import {
  activityQuerySchema,
  documentActivityQuerySchema,
  type ActivityQueryDto,
  type DocumentActivityQueryDto,
} from './dto/activity.dto.js';

@ApiTags('docs')
@ApiBearerAuth()
@Controller('docs')
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  @Get('spaces/:spaceId/activities')
  @RequirePerms('docs:activity:read')
  @ApiOperation({ summary: '空间变更流（谁/何时/哪个文档/什么动作）' })
  listSpace(
    @Param('spaceId') spaceId: string,
    @Query(new ZodValidationPipe(activityQuerySchema)) query: ActivityQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.activityService.listSpace(spaceId, query, user);
  }

  @Get('documents/:id/activities')
  @RequirePerms('docs:activity:read')
  @ApiOperation({ summary: '文档时间线（含删除/恢复/移动记录）' })
  listDocument(
    @Param('id') documentId: string,
    @Query(new ZodValidationPipe(documentActivityQuerySchema)) query: DocumentActivityQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.activityService.listDocument(documentId, query, user);
  }
}