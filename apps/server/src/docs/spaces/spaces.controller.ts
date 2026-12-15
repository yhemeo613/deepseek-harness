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
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { Audit } from '../../common/audit/audit.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { zodToOpenApi } from '../../common/utils/zod-openapi.util.js';
import type { AuthUser } from '../../auth/auth.types.js';
import {
  createSpaceSchema,
  updateSpaceSchema,
  type CreateSpaceDto,
  type UpdateSpaceDto,
} from '../dto/spaces.dto.js';
import { SpacesService } from './spaces.service.js';

const idPipe = new ZodValidationPipe(z.string().min(1).max(64));

/**
 * 空间管理接口。
 *
 * 全局前缀 /api/v1 + 本控制器 docs/spaces → /api/v1/docs/spaces。
 * TODO(P3-409): 接入 docs:space:* 权限码（当前先做空间成员/可见性校验）。
 */
@ApiTags('docs/spaces')
@ApiBearerAuth()
@Controller('docs/spaces')
export class SpacesController {
  constructor(private readonly spacesService: SpacesService) {}

  @Get()
  @RequirePerms('docs:space:read')
  @ApiOperation({ summary: '当前用户可见空间（INTERNAL 全部 + PRIVATE 仅成员）' })
  list(@CurrentUser() user: AuthUser) {
    return this.spacesService.list(user);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('docs:space:create')
  @Audit({ module: 'docs:space', action: 'create', targetType: 'doc_space' })
  @ApiOperation({ summary: '创建空间（创建者自动成为 OWNER）' })
  @ApiBody({ schema: zodToOpenApi(createSpaceSchema) })
  create(
    @Body(new ZodValidationPipe(createSpaceSchema)) dto: CreateSpaceDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.spacesService.create(dto, user);
  }

  @Get(':id')
  @RequirePerms('docs:space:read')
  @ApiOperation({ summary: '空间详情（含成员数与文档数）' })
  get(
    @Param('id', idPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.spacesService.get(id, user);
  }

  @Patch(':id')
  @RequirePerms('docs:space:update')
  @Audit({ module: 'docs:space', action: 'update', targetType: 'doc_space' })
  @ApiOperation({ summary: '更新空间（仅 OWNER 或管理员）' })
  @ApiBody({ schema: zodToOpenApi(updateSpaceSchema) })
  update(
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(updateSpaceSchema)) dto: UpdateSpaceDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.spacesService.update(id, dto, user);
  }

  @Delete(':id')
  @RequirePerms('docs:space:delete')
  @Audit({ module: 'docs:space', action: 'delete', targetType: 'doc_space' })
  @ApiOperation({ summary: '软删除空间（仅 OWNER 或管理员）' })
  remove(
    @Param('id', idPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.spacesService.remove(id, user);
  }
}