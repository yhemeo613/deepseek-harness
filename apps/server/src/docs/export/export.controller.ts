import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuditService } from '../../common/audit/audit.service.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { ExportService } from './export.service.js';

@ApiTags('docs')
@ApiBearerAuth()
@Controller('docs')
export class ExportController {
  constructor(
    private readonly exportService: ExportService,
    private readonly auditService: AuditService,
  ) {}

  @Get('documents/:id/compare/export')
  @RequirePerms('docs:compare:read')
  @ApiProduces(
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/pdf',
  )
  @ApiOperation({ summary: '导出对比结果（docx / pdf），复用版本对比权限' })
  async export(
    @Param('id') id: string,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('format') format: string | undefined,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const startedAt = Date.now();
    const auditBase = {
      module: 'docs:compare',
      action: 'export',
      targetType: 'doc_version',
      targetId: (to ?? id).slice(0, 64),
      requestMethod: req.method,
      requestUrl: req.originalUrl,
      actorId: user.id,
      actorName: user.email,
      ip: req.ip ?? null,
      userAgent: this.header(req, 'user-agent'),
      body: { format: format ?? null, from: from ?? null, to: to ?? null },
    };

    try {
      const file = await this.exportService.export(id, { from, to, format }, user);

      await this.auditService.record({
        ...auditBase,
        targetId: file.to.id,
        description: `导出对比 ${file.format.toUpperCase()} V${file.from.versionNo} → V${file.to.versionNo}`,
        after: {
          format: file.format,
          from: file.from.id,
          to: file.to.id,
          filename: file.filename,
          size: file.buffer.byteLength,
        },
        success: true,
        durationMs: Date.now() - startedAt,
      });

      res.setHeader('Content-Type', file.contentType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      );
      res.setHeader('Content-Length', String(file.buffer.byteLength));
      res.send(file.buffer);
    } catch (error) {
      await this.auditService.record({
        ...auditBase,
        description: `导出对比 ${format ?? '未知格式'} 失败`,
        success: false,
        errorMessage: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - startedAt,
      });
      throw error;
    }
  }

  private header(req: Request, name: string): string | null {
    const value = req.headers[name];
    if (!value) return null;
    return Array.isArray(value) ? value.join(', ') : value;
  }
}