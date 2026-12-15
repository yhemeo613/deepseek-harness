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
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { Audit } from '../../common/audit/audit.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { zodToOpenApi } from '../../common/utils/zod-openapi.util.js';
import type { AuthUser } from '../../auth/auth.types.js';
import {
  createFolderSchema,
  listFoldersQuerySchema,
  treeQuerySchema,
  updateFolderSchema,
  type CreateFolderDto,
  type ListFoldersQueryDto,
  type TreeQueryDto,
  type UpdateFolderDto,
} from '../dto/spaces.dto.js';
import { FoldersService } from './folders.service.js';

const idPipe = new ZodValidationPipe(z.string().min(1).max(64));

/**
 * 空间内目录列表 / 新建（挂在 /docs/spaces/:id/folders 下）。
 * TODO(P3-409): 接入 docs:folder:read / docs:folder:create 权限码。
 */
@ApiTags('docs/spaces')
@ApiBearerAuth()
@Controller('docs/spaces/:id/folders')
export class SpaceFoldersController {
  constructor(private readonly foldersService: FoldersService) {}

  @Get()
  @RequirePerms('docs:folder:read')
  @ApiOperation({ summary: '当前层目录列表（懒加载，parentId 为空表示根层）' })
  @ApiQuery({ name: 'parentId', required: false, schema: { type: 'string' } })
  list(
    @Param('id', idPipe) spaceId: string,
    @Query(new ZodValidationPipe(listFoldersQuerySchema))
    query: ListFoldersQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.foldersService.list(spaceId, query, user);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('docs:folder:create')
  @Audit({ module: 'docs:folder', action: 'create', targetType: 'doc_folder' })
  @ApiOperation({ summary: '新建空目录（同名/同路径返回 409）' })
  @ApiBody({ schema: zodToOpenApi(createFolderSchema) })
  create(
    @Param('id', idPipe) spaceId: string,
    @Body(new ZodValidationPipe(createFolderSchema)) dto: CreateFolderDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.foldersService.create(spaceId, dto, user);
  }
}

/**
 * 空间目录树当前层（目录 + 文档摘要），供前端树懒加载。
 * TODO(P3-409): 接入 docs:folder:read 权限码。
 */
@ApiTags('docs/spaces')
@ApiBearerAuth()
@Controller('docs/spaces/:id/tree')
export class SpaceTreeController {
  constructor(private readonly foldersService: FoldersService) {}

  @Get()
  @RequirePerms('docs:folder:read')
  @ApiOperation({ summary: '当前层目录与文档摘要（不含正文）' })
  @ApiQuery({ name: 'folderId', required: false, schema: { type: 'string' } })
  tree(
    @Param('id', idPipe) spaceId: string,
    @Query(new ZodValidationPipe(treeQuerySchema)) query: TreeQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.foldersService.tree(spaceId, query, user);
  }
}

/**
 * 目录自身的重命名 / 移动 / 删除（挂在 /docs/folders 下）。
 * TODO(P3-409): 接入 docs:folder:update / docs:folder:delete 权限码。
 */
@ApiTags('docs/folders')
@ApiBearerAuth()
@Controller('docs/folders')
export class FoldersController {
  constructor(private readonly foldersService: FoldersService) {}

  @Patch(':id')
  @RequirePerms('docs:folder:update')
  @Audit({ module: 'docs:folder', action: 'update', targetType: 'doc_folder' })
  @ApiOperation({ summary: '重命名/移动目录（重算后代与文档 path，写 MOVE/RENAME）' })
  @ApiBody({ schema: zodToOpenApi(updateFolderSchema) })
  update(
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(updateFolderSchema)) dto: UpdateFolderDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.foldersService.update(id, dto, user);
  }

  @Delete(':id')
  @RequirePerms('docs:folder:delete')
  @Audit({ module: 'docs:folder', action: 'delete', targetType: 'doc_folder' })
  @ApiOperation({ summary: '删除空目录（非空返回 409）' })
  remove(
    @Param('id', idPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.foldersService.remove(id, user);
  }
}