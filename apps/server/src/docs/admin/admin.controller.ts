import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { Audit } from '../../common/audit/audit.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { zodToOpenApi } from '../../common/utils/zod-openapi.util.js';
import { AdminService } from './admin.service.js';
import {
  cleanupOrphansSchema,
  updateAdminSettingsSchema,
  type CleanupOrphansDto,
  type UpdateAdminSettingsDto,
} from './dto/admin.dto.js';

/**
 * 管理端接口（P3-418）。
 *
 * 路由前缀由全局 `/api/v1` 提供：
 * - GET   /docs/admin/stats            容量/数量统计
 * - GET   /docs/admin/settings         功能开关（Redis）
 * - PATCH /docs/admin/settings         修改开关
 * - POST  /docs/admin/cleanup-orphans  孤儿 blob 清理（默认 dry-run）
 *
 * 到期回收站清理 `POST /docs/admin/purge-expired` 与搜索索引重放
 * `POST /docs/admin/reindex` 分别由 Trash / Search 模块提供，本模块不重复实现。
 */
@ApiTags('docs/admin')
@ApiBearerAuth()
@Controller('docs/admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('stats')
  @RequirePerms('docs:admin:read')
  @ApiOperation({ summary: '文档平台统计：空间/文档/版本/回收站/资产/容量' })
  getStats() {
    return this.adminService.getStats();
  }

  @Get('settings')
  @RequirePerms('docs:admin:read')
  @ApiOperation({ summary: '读取功能开关（历史检索/图片上传/上传上限）' })
  getSettings() {
    return this.adminService.getSettings();
  }

  @Patch('settings')
  @RequirePerms('docs:admin:update')
  @Audit({ module: 'docs:admin', action: 'update-settings', targetType: 'docs_settings' })
  @ApiOperation({ summary: '修改功能开关（Redis，不落库）' })
  @ApiBody({ schema: zodToOpenApi(updateAdminSettingsSchema) })
  updateSettings(
    @Body(new ZodValidationPipe(updateAdminSettingsSchema)) dto: UpdateAdminSettingsDto,
  ) {
    return this.adminService.updateSettings(dto);
  }

  @Post('cleanup-orphans')
  @HttpCode(HttpStatus.OK)
  @RequirePerms('docs:admin:update')
  @Audit({ module: 'docs:admin', action: 'cleanup-orphans', targetType: 'doc_blob' })
  @ApiOperation({ summary: '孤儿 blob 清理：默认 dry-run，仅统计不删除' })
  @ApiBody({ schema: zodToOpenApi(cleanupOrphansSchema) })
  cleanupOrphans(
    @Body(new ZodValidationPipe(cleanupOrphansSchema)) dto: CleanupOrphansDto,
  ) {
    return this.adminService.cleanupOrphans(dto);
  }
}