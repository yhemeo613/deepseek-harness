import { Body, Controller, Delete, Get, Param, Patch, Post, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { Audit } from '../../common/audit/audit.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { zodToOpenApi } from '../../common/utils/zod-openapi.util.js';
import { OrgsService } from './orgs.service.js';
import {
  createOrgSchema,
  updateOrgSchema,
  type CreateOrgDto,
  type UpdateOrgDto,
} from './dto/orgs.dto.js';

@ApiTags('system/orgs')
@ApiBearerAuth()
@Controller('system/orgs')
export class OrgsController {
  constructor(private readonly orgsService: OrgsService) {}

  @Get('tree')
  @RequirePerms('system:org:read')
  @ApiOperation({ summary: '部门树' })
  tree() {
    return this.orgsService.tree();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('system:org:create')
  @Audit({ module: 'system:org', action: 'create', targetType: 'org' })
  @ApiOperation({ summary: '新增部门' })
  @ApiBody({ schema: zodToOpenApi(createOrgSchema) })
  create(@Body(new ZodValidationPipe(createOrgSchema)) dto: CreateOrgDto) {
    return this.orgsService.create(dto);
  }

  @Patch(':id')
  @RequirePerms('system:org:update')
  @Audit({ module: 'system:org', action: 'update', targetType: 'org' })
  @ApiOperation({ summary: '更新部门（含移动，禁止成环）' })
  @ApiBody({ schema: zodToOpenApi(updateOrgSchema) })
  update(
    @Param('id', new ZodValidationPipe(z.string())) id: string,
    @Body(new ZodValidationPipe(updateOrgSchema)) dto: UpdateOrgDto,
  ) {
    return this.orgsService.update(id, dto);
  }

  @Delete(':id')
  @RequirePerms('system:org:delete')
  @Audit({ module: 'system:org', action: 'delete', targetType: 'org' })
  @ApiOperation({ summary: '删除部门（有子部门或成员时拒绝）' })
  remove(@Param('id', new ZodValidationPipe(z.string())) id: string) {
    return this.orgsService.remove(id);
  }
}