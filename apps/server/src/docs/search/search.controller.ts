import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { Audit } from '../../common/audit/audit.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { zodToOpenApi } from '../../common/utils/zod-openapi.util.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { SearchService } from './search.service.js';
import {
  reindexSchema,
  searchQuerySchema,
  type ReindexDto,
  type SearchQueryDto,
} from './dto/search.dto.js';

@ApiTags('docs')
@ApiBearerAuth()
@Controller('docs/search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @RequirePerms('docs:search:use')
  @ApiOperation({ summary: '全文检索（标题+正文+历史版本，带版本位置）' })
  search(
    @Query(new ZodValidationPipe(searchQuerySchema)) query: SearchQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.searchService.search(query, user);
  }
}

@ApiTags('docs/admin')
@ApiBearerAuth()
@Controller('docs/admin')
export class SearchAdminController {
  constructor(private readonly searchService: SearchService) {}

  @Post('reindex')
  @HttpCode(HttpStatus.OK)
  @RequirePerms('docs:admin:update')
  @Audit({ module: 'docs:search', action: 'reindex', targetType: 'doc_search_index' })
  @ApiOperation({ summary: '重放搜索索引（补齐历史版本，可限定 spaceId）' })
  @ApiBody({ schema: zodToOpenApi(reindexSchema) })
  reindex(
    @Body(new ZodValidationPipe(reindexSchema)) dto: ReindexDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.searchService.reindex(dto, user);
  }
}