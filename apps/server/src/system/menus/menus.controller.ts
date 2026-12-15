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
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { Audit } from '../../common/audit/audit.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { zodToOpenApi } from '../../common/utils/zod-openapi.util.js';
import { MenusService } from './menus.service.js';
import {
  createMenuSchema,
  updateMenuSchema,
  type CreateMenuDto,
  type UpdateMenuDto,
} from './dto/menus.dto.js';

const idPipe = new ZodValidationPipe(z.string().min(1).max(64));

@ApiTags('system/menus')
@ApiBearerAuth()
@Controller('system/menus')
export class MenusController {
  constructor(private readonly menusService: MenusService) {}

  @Get('tree')
  @RequirePerms('system:menu:read')
  @ApiOperation({ summary: '全量权限树（目录/页面/按钮/接口）' })
  tree() {
    return this.menusService.tree();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('system:menu:create')
  @Audit({ module: 'system:menu', action: 'create', targetType: 'menu' })
  @ApiOperation({ summary: '新增权限节点' })
  @ApiBody({ schema: zodToOpenApi(createMenuSchema) })
  create(@Body(new ZodValidationPipe(createMenuSchema)) dto: CreateMenuDto) {
    return this.menusService.create(dto);
  }

  @Patch(':id')
  @RequirePerms('system:menu:update')
  @Audit({ module: 'system:menu', action: 'update', targetType: 'menu' })
  @ApiOperation({ summary: '更新权限节点（含移动，禁止成环）' })
  @ApiBody({ schema: zodToOpenApi(updateMenuSchema) })
  update(
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(updateMenuSchema)) dto: UpdateMenuDto,
  ) {
    return this.menusService.update(id, dto);
  }

  @Delete(':id')
  @RequirePerms('system:menu:delete')
  @Audit({ module: 'system:menu', action: 'delete', targetType: 'menu' })
  @ApiOperation({ summary: '删除权限节点（有子节点时拒绝）' })
  remove(@Param('id', idPipe) id: string) {
    return this.menusService.remove(id);
  }
}