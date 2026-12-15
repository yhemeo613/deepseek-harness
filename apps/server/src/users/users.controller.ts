import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { UserRole } from '../generated/prisma/client.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { zodToOpenApi } from '../common/utils/zod-openapi.util.js';
import { UsersService } from './users.service.js';
import {
  listUsersQuerySchema,
  updateUserSchema,
  type ListUsersQueryDto,
  type UpdateUserDto,
} from './dto/users.dto.js';
import type { AuthUser } from '../auth/auth.types.js';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOperation({ summary: '当前登录用户信息' })
  me(@CurrentUser() user: AuthUser) {
    return this.usersService.findById(user.id);
  }

  @Get()
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: '用户列表（管理员）' })
  @ApiQuery({ name: 'page', schema: { type: 'integer', minimum: 1 } })
  @ApiQuery({ name: 'size', schema: { type: 'integer', minimum: 1, maximum: 100 } })
  @ApiQuery({ name: 'q', required: false, schema: { type: 'string' } })
  @ApiQuery({ name: 'role', required: false, enum: ['USER', 'ADMIN'] })
  list(@Query(new ZodValidationPipe(listUsersQuerySchema)) query: ListUsersQueryDto) {
    return this.usersService.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: '用户详情（Redis 缓存 60s）' })
  findById(@Param('id', new ZodValidationPipe(z.string())) id: string) {
    return this.usersService.findById(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: '更新用户（本人可改昵称；特权字段仅管理员）' })
  @ApiBody({ schema: zodToOpenApi(updateUserSchema) })
  update(
    @Param('id', new ZodValidationPipe(z.string())) id: string,
    @Body(new ZodValidationPipe(updateUserSchema)) dto: UpdateUserDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.usersService.update(id, dto, { id: user.id, role: user.role });
  }

  @Delete(':id')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: '删除用户（管理员，级联删除其文章）' })
  remove(@Param('id', new ZodValidationPipe(z.string())) id: string) {
    return this.usersService.remove(id);
  }
}
