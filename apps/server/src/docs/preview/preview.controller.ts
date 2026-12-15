import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { PreviewService } from './preview.service.js';
import { previewQuerySchema, type PreviewQueryDto } from './dto/preview.dto.js';

@ApiTags('docs')
@ApiBearerAuth()
@Controller('docs/documents/:id/preview')
export class PreviewController {
  constructor(private readonly previewService: PreviewService) {}

  @Get()
  @RequirePerms('docs:document:read')
  @ApiOperation({ summary: '文档结构化预览（xlsx/pptx 结构化，其他按内容块）' })
  preview(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(previewQuerySchema)) query: PreviewQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.previewService.preview(id, query, user);
  }
}