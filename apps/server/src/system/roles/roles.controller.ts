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
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { Audit } from '../../common/audit/audit.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { zodToOpenApi } from '../../common/utils/zod-openapi.util.js';
import { RolesService } from './roles.service.js';
import {
  assignPermissionsSchema,
  assignRoleUsersSchema,
  createRoleSchema,
  listRolesQuerySchema,
  updateRoleSchema,
  type AssignPermissionsDto,
  type AssignRoleUsersDto,
  type CreateRoleDto,
  type ListRolesQueryDto,
  type UpdateRoleDto,
} from './dto/roles.dto.js';

const idPipe = new ZodValidationPipe(z.string().min(1).max(64));

@ApiTags('system/roles')
@ApiBearerAuth()
@Controller('system/roles')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Get()
  @RequirePerms('system:role:read')
  @ApiOperation({ summary: '角色列表（分页，含成员/权限数量）' })
  @ApiQuery({ name: 'page', required: false, schema: { type: 'integer', minimum: 1 } })
  @ApiQuery({ name: 'size', required: false, schema: { type: 'integer', minimum: 1, maximum: 100 } })
  @ApiQuery({ name: 'q', required: false, schema: { type: 'string' } })
  @ApiQuery({ name: 'status', required: false, enum: ['ENABLED', 'DISABLED'] })
  list(@Query(new ZodValidationPipe(listRolesQuerySchema)) query: ListRolesQueryDto) {
    return this.rolesService.list(query);
  }

  @Get(':id')
  @RequirePerms('system:role:read')
  @ApiOperation({ summary: '角色详情（含 permissionIds 与成员数）' })
  detail(@Param('id', idPipe) id: string) {
    return this.rolesService.detail(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('system:role:create')
  @Audit({ module: 'system:role', action: 'create', targetType: 'role' })
  @ApiOperation({ summary: '新增角色' })
  @ApiBody({ schema: zodToOpenApi(createRoleSchema) })
  create(@Body(new ZodValidationPipe(createRoleSchema)) dto: CreateRoleDto) {
    return this.rolesService.create(dto);
  }

  @Patch(':id')
  @RequirePerms('system:role:update')
  @Audit({ module: 'system:role', action: 'update', targetType: 'role' })
  @ApiOperation({ summary: '更新角色（内置角色禁止改编码/名称）' })
  @ApiBody({ schema: zodToOpenApi(updateRoleSchema) })
  update(
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(updateRoleSchema)) dto: UpdateRoleDto,
  ) {
    return this.rolesService.update(id, dto);
  }

  @Delete(':id')
  @RequirePerms('system:role:delete')
  @Audit({ module: 'system:role', action: 'delete', targetType: 'role' })
  @ApiOperation({ summary: '删除角色（内置或有成员时拒绝）' })
  remove(@Param('id', idPipe) id: string) {
    return this.rolesService.remove(id);
  }

  @Put(':id/permissions')
  @RequirePerms('system:role:assign')
  @Audit({ module: 'system:role', action: 'assign-permissions', targetType: 'role' })
  @ApiOperation({ summary: '全量替换角色权限（即时生效）' })
  @ApiBody({ schema: zodToOpenApi(assignPermissionsSchema) })
  assignPermissions(
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(assignPermissionsSchema)) dto: AssignPermissionsDto,
  ) {
    return this.rolesService.assignPermissions(id, dto);
  }

  @Put(':id/users')
  @RequirePerms('system:role:assign')
  @Audit({ module: 'system:role', action: 'assign-users', targetType: 'role' })
  @ApiOperation({ summary: '全量替换角色成员（即时生效）' })
  @ApiBody({ schema: zodToOpenApi(assignRoleUsersSchema) })
  assignUsers(
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(assignRoleUsersSchema)) dto: AssignRoleUsersDto,
  ) {
    return this.rolesService.assignUsers(id, dto);
  }
}