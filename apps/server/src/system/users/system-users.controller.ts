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
import { SystemUsersService } from './system-users.service.js';
import {
  assignUserRolesSchema,
  createSystemUserSchema,
  listSystemUsersQuerySchema,
  resetPasswordSchema,
  updateSystemUserSchema,
  updateUserStatusSchema,
  type AssignUserRolesDto,
  type CreateSystemUserDto,
  type ListSystemUsersQueryDto,
  type ResetPasswordDto,
  type UpdateSystemUserDto,
  type UpdateUserStatusDto,
} from './dto/system-users.dto.js';

const idPipe = new ZodValidationPipe(z.string().min(1).max(64));

@ApiTags('system/users')
@ApiBearerAuth()
@Controller('system/users')
export class SystemUsersController {
  constructor(private readonly systemUsersService: SystemUsersService) {}

  @Get()
  @RequirePerms('system:user:read')
  @ApiOperation({ summary: '成员列表（分页，按部门/状态/关键字过滤）' })
  @ApiQuery({ name: 'page', required: false, schema: { type: 'integer', minimum: 1 } })
  @ApiQuery({ name: 'size', required: false, schema: { type: 'integer', minimum: 1, maximum: 100 } })
  @ApiQuery({ name: 'q', required: false, schema: { type: 'string' } })
  @ApiQuery({ name: 'orgId', required: false, schema: { type: 'string' } })
  @ApiQuery({ name: 'isActive', required: false, schema: { type: 'boolean' } })
  list(
    @Query(new ZodValidationPipe(listSystemUsersQuerySchema)) query: ListSystemUsersQueryDto,
  ) {
    return this.systemUsersService.list(query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('system:user:create')
  @Audit({ module: 'system:user', action: 'create', targetType: 'user' })
  @ApiOperation({ summary: '新增成员（可同时分配角色）' })
  @ApiBody({ schema: zodToOpenApi(createSystemUserSchema) })
  create(@Body(new ZodValidationPipe(createSystemUserSchema)) dto: CreateSystemUserDto) {
    return this.systemUsersService.create(dto);
  }

  @Patch(':id')
  @RequirePerms('system:user:update')
  @Audit({ module: 'system:user', action: 'update', targetType: 'user' })
  @ApiOperation({ summary: '更新成员（内置用户不可禁用）' })
  @ApiBody({ schema: zodToOpenApi(updateSystemUserSchema) })
  update(
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(updateSystemUserSchema)) dto: UpdateSystemUserDto,
  ) {
    return this.systemUsersService.update(id, dto);
  }

  @Delete(':id')
  @RequirePerms('system:user:delete')
  @Audit({ module: 'system:user', action: 'delete', targetType: 'user' })
  @ApiOperation({ summary: '删除成员（内置用户拒绝）' })
  remove(@Param('id', idPipe) id: string) {
    return this.systemUsersService.remove(id);
  }

  @Put(':id/roles')
  @RequirePerms('system:user:assign')
  @Audit({ module: 'system:user', action: 'assign-roles', targetType: 'user' })
  @ApiOperation({ summary: '全量替换成员角色（即时生效）' })
  @ApiBody({ schema: zodToOpenApi(assignUserRolesSchema) })
  assignRoles(
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(assignUserRolesSchema)) dto: AssignUserRolesDto,
  ) {
    return this.systemUsersService.assignRoles(id, dto);
  }

  @Patch(':id/status')
  @RequirePerms('system:user:update')
  @Audit({ module: 'system:user', action: 'update-status', targetType: 'user' })
  @ApiOperation({ summary: '启用/禁用成员' })
  @ApiBody({ schema: zodToOpenApi(updateUserStatusSchema) })
  updateStatus(
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(updateUserStatusSchema)) dto: UpdateUserStatusDto,
  ) {
    return this.systemUsersService.updateStatus(id, dto.isActive);
  }

  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  @RequirePerms('system:user:reset-password')
  @Audit({ module: 'system:user', action: 'reset-password', targetType: 'user' })
  @ApiOperation({ summary: '重置成员密码（走统一密码策略）' })
  @ApiBody({ schema: zodToOpenApi(resetPasswordSchema) })
  resetPassword(
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(resetPasswordSchema)) dto: ResetPasswordDto,
  ) {
    return this.systemUsersService.resetPassword(id, dto);
  }
}