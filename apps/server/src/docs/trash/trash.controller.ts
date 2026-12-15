import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { Audit } from '../../common/audit/audit.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { zodToOpenApi } from '../../common/utils/zod-openapi.util.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { TrashService } from './trash.service.js';
import {
  confirmSpaceNameSchema,
  trashQuerySchema,
  type ConfirmSpaceNameDto,
  type TrashQueryDto,
} from './dto/trash.dto.js';

/**
 * 回收站接口（P3-408）。
 *
 * 路由前缀由全局 `/api/v1` 提供：
 * - GET    /docs/spaces/:spaceId/trash          列表
 * - POST   /docs/documents/:id/restore-from-trash 恢复
 * - DELETE /docs/documents/:id/purge            单篇彻底删除
 * - DELETE /docs/spaces/:spaceId/trash          清空空间回收站
 * - POST   /docs/admin/purge-expired            到期清理（手动/cron 触发）
 */
@ApiTags('docs/trash')
@ApiBearerAuth()
@Controller('docs')
export class TrashController {
  constructor(private readonly trashService: TrashService) {}

  @Get('spaces/:spaceId/trash')
  @RequirePerms('docs:trash:read')
  @ApiOperation({ summary: '回收站列表（删除人/时间/原目录/剩余天数）' })
  list(
    @Param('spaceId') spaceId: string,
    @Query(new ZodValidationPipe(trashQuerySchema)) query: TrashQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.trashService.list(spaceId, query, user);
  }

  @Post('documents/:id/restore-from-trash')
  @HttpCode(HttpStatus.OK)
  @RequirePerms('docs:trash:restore')
  @Audit({ module: 'docs:trash', action: 'restore', targetType: 'doc_document' })
  @ApiOperation({ summary: '从回收站恢复（原目录仍在则回原目录，否则回根目录）' })
  restore(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.trashService.restoreFromTrash(id, user);
  }

  @Delete('documents/:id/purge')
  @RequirePerms('docs:trash:purge')
  @Audit({ module: 'docs:trash', action: 'purge', targetType: 'doc_document' })
  @ApiOperation({ summary: '彻底删除单篇文档（输入空间名二次确认）' })
  @ApiBody({ schema: zodToOpenApi(confirmSpaceNameSchema) })
  purge(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(confirmSpaceNameSchema)) dto: ConfirmSpaceNameDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.trashService.purgeDocument(id, dto, user);
  }

  @Delete('spaces/:spaceId/trash')
  @RequirePerms('docs:trash:purge')
  @Audit({ module: 'docs:trash', action: 'purge-space', targetType: 'doc_document' })
  @ApiOperation({ summary: '清空空间回收站（输入空间名二次确认，逐条写 PURGE）' })
  @ApiBody({ schema: zodToOpenApi(confirmSpaceNameSchema) })
  clear(
    @Param('spaceId') spaceId: string,
    @Body(new ZodValidationPipe(confirmSpaceNameSchema)) dto: ConfirmSpaceNameDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.trashService.clearSpaceTrash(spaceId, dto, user);
  }

  @Post('admin/purge-expired')
  @HttpCode(HttpStatus.OK)
  @RequirePerms('docs:admin:update')
  @Audit({ module: 'docs:trash', action: 'purge-expired', targetType: 'doc_document' })
  @ApiOperation({ summary: '到期清理：删除 purgeAt <= now 的回收站文档' })
  purgeExpired() {
    return this.trashService.purgeExpired();
  }
}