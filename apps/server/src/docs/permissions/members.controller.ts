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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { Audit } from '../../common/audit/audit.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import type { AuthUser } from '../../auth/auth.types.js';
import {
  MembersService,
  updateMemberSchema,
  upsertMemberSchema,
} from './members.service.js';

@ApiTags('docs/members')
@ApiBearerAuth()
@Controller('docs/spaces/:spaceId/members')
export class MembersController {
  constructor(private readonly membersService: MembersService) {}

  @Get()
  @RequirePerms('docs:admin:read')
  @ApiOperation({ summary: '空间成员列表' })
  list(@Param('spaceId') spaceId: string, @CurrentUser() user: AuthUser) {
    return this.membersService.list(spaceId, user);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('docs:admin:update')
  @Audit({ module: 'docs:space-member', action: 'upsert', targetType: 'doc_space_member' })
  @ApiOperation({ summary: '添加/调整空间成员角色' })
  upsert(
    @Param('spaceId') spaceId: string,
    @Body(new ZodValidationPipe(upsertMemberSchema)) dto: { userId: string; role: 'VIEWER' | 'EDITOR' | 'OWNER' },
    @CurrentUser() user: AuthUser,
  ) {
    return this.membersService.upsert(spaceId, dto, user);
  }

  @Patch(':userId')
  @RequirePerms('docs:admin:update')
  @Audit({ module: 'docs:space-member', action: 'update', targetType: 'doc_space_member' })
  @ApiOperation({ summary: '修改成员角色（至少保留一个 OWNER）' })
  update(
    @Param('spaceId') spaceId: string,
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(updateMemberSchema)) dto: { role: 'VIEWER' | 'EDITOR' | 'OWNER' },
    @CurrentUser() user: AuthUser,
  ) {
    return this.membersService.update(spaceId, userId, dto, user);
  }

  @Delete(':userId')
  @RequirePerms('docs:admin:update')
  @Audit({ module: 'docs:space-member', action: 'remove', targetType: 'doc_space_member' })
  @ApiOperation({ summary: '移除空间成员（至少保留一个 OWNER）' })
  remove(
    @Param('spaceId') spaceId: string,
    @Param('userId') userId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.membersService.remove(spaceId, userId, user);
  }
}