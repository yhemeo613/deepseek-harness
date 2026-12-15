import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { CompareService } from './compare.service.js';
import { compareQuerySchema, type CompareQueryDto } from './dto/compare.dto.js';

@ApiTags('docs')
@ApiBearerAuth()
@Controller('docs')
export class CompareController {
  constructor(private readonly compareService: CompareService) {}

  @Get('documents/:id/compare')
  @RequirePerms('docs:compare:read')
  @ApiOperation({ summary: '版本块级对比（默认上一版 → 当前版）' })
  compare(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(compareQuerySchema)) query: CompareQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.compareService.compare(id, query, user);
  }
}