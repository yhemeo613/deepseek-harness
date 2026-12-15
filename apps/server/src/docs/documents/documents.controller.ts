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
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { Audit } from '../../common/audit/audit.decorator.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { zodToOpenApi } from '../../common/utils/zod-openapi.util.js';
import type { AuthUser } from '../../auth/auth.types.js';
import { DocumentsService, type UploadedDocumentFile } from './documents.service.js';
import { docsUploadLimitBytes } from './upload.constants.js';
import {
  createDocumentSchema,
  documentDetailQuerySchema,
  listDocumentsQuerySchema,
  listVersionsQuerySchema,
  restoreVersionSchema,
  saveVersionSchema,
  updateDocumentSchema,
  uploadDocumentSchema,
  uploadVersionSchema,
  type CreateDocumentDto,
  type DocumentDetailQueryDto,
  type ListDocumentsQueryDto,
  type ListVersionsQueryDto,
  type RestoreVersionDto,
  type SaveVersionDto,
  type UpdateDocumentDto,
  type UploadDocumentDto,
  type UploadVersionDto,
} from './dto/documents.dto.js';

/**
 * multipart 文件上传拦截器：上限每次请求读取 DOCS_MAX_UPLOAD_MB。
 * 用函数形式的 limits，避开装饰器在 .env 载入前求值的问题。
 */
function documentFileInterceptor() {
  return FileInterceptor('file', {
    // 浏览器按 UTF-8 发送 filename，busboy 默认 latin1 会把中文名解成乱码
    defParamCharset: 'utf8',
    limits: () => ({ fileSize: docsUploadLimitBytes() }),
  });
}

const uploadDocumentBodySchema = {
  type: 'object',
  required: ['file'],
  properties: {
    file: { type: 'string', format: 'binary' },
    folderId: { type: 'string' },
    name: { type: 'string' },
    message: { type: 'string' },
  },
};

const uploadVersionBodySchema = {
  type: 'object',
  required: ['file', 'baseVersionId'],
  properties: {
    file: { type: 'string', format: 'binary' },
    baseVersionId: { type: 'string' },
    message: { type: 'string' },
  },
};

@ApiTags('docs')
@ApiBearerAuth()
@Controller('docs')
export class DocumentsController {
  constructor(
    private readonly documentsService: DocumentsService,
    private readonly auditService: AuditService,
  ) {}

  @Get('spaces/:spaceId/documents')
  @RequirePerms('docs:document:read')
  @ApiOperation({ summary: '空间内文档列表（可按目录/标题过滤）' })
  list(
    @Param('spaceId') spaceId: string,
    @Query(new ZodValidationPipe(listDocumentsQuerySchema)) query: ListDocumentsQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.documentsService.list(spaceId, query, user);
  }

  @Post('spaces/:spaceId/documents')
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('docs:document:create')
  @Audit({ module: 'docs:document', action: 'create', targetType: 'doc_document' })
  @ApiOperation({ summary: '新建富文本文档（生成 V1）' })
  @ApiBody({ schema: zodToOpenApi(createDocumentSchema) })
  create(
    @Param('spaceId') spaceId: string,
    @Body(new ZodValidationPipe(createDocumentSchema)) dto: CreateDocumentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.documentsService.create(spaceId, dto, user);
  }

  @Post('spaces/:spaceId/documents/upload')
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('docs:document:create')
  @Audit({ module: 'docs:document', action: 'upload', targetType: 'doc_document' })
  @UseInterceptors(documentFileInterceptor())
  @ApiOperation({ summary: '上传文件作为新文档（生成 V1，内容寻址）' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: uploadDocumentBodySchema })
  uploadDocument(
    @Param('spaceId') spaceId: string,
    @UploadedFile() file: UploadedDocumentFile | undefined,
    @Body(new ZodValidationPipe(uploadDocumentSchema)) dto: UploadDocumentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.documentsService.uploadDocument(spaceId, file, dto, user);
  }

  @Get('documents/:id')
  @RequirePerms('docs:document:read')
  @ApiOperation({ summary: '文档详情（默认当前版本正文，可指定历史版本）' })
  detail(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(documentDetailQuerySchema)) query: DocumentDetailQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.documentsService.getById(id, query, user);
  }

  @Patch('documents/:id')
  @RequirePerms('docs:document:update')
  @Audit({ module: 'docs:document', action: 'update', targetType: 'doc_document' })
  @ApiOperation({ summary: '重命名 / 移动文档（历史保持连续）' })
  @ApiBody({ schema: zodToOpenApi(updateDocumentSchema) })
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateDocumentSchema)) dto: UpdateDocumentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.documentsService.update(id, dto, user);
  }

  @Delete('documents/:id')
  @RequirePerms('docs:document:delete')
  @Audit({ module: 'docs:document', action: 'delete', targetType: 'doc_document' })
  @ApiOperation({ summary: '删除文档到回收站（软删除）' })
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.documentsService.remove(id, user);
  }

  @Get('documents/:id/versions')
  @RequirePerms('docs:version:read')
  @ApiOperation({ summary: '版本列表（按版本号倒序）' })
  versions(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(listVersionsQuerySchema)) query: ListVersionsQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.documentsService.listVersions(id, query, user);
  }

  @Post('documents/:id/versions')
  @RequirePerms('docs:document:update')
  @Audit({ module: 'docs:document', action: 'save-version', targetType: 'doc_version' })
  @ApiOperation({ summary: '保存新版本（baseVersionId 乐观锁，冲突 409）' })
  @ApiBody({ schema: zodToOpenApi(saveVersionSchema) })
  saveVersion(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(saveVersionSchema)) dto: SaveVersionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.documentsService.saveVersion(id, dto, user);
  }

  @Post('documents/:id/upload')
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('docs:document:update')
  @Audit({ module: 'docs:document', action: 'upload-version', targetType: 'doc_version' })
  @UseInterceptors(documentFileInterceptor())
  @ApiOperation({ summary: '上传文件作为新版本（扩展名需一致，baseVersionId 乐观锁）' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: uploadVersionBodySchema })
  uploadVersion(
    @Param('id') id: string,
    @UploadedFile() file: UploadedDocumentFile | undefined,
    @Body(new ZodValidationPipe(uploadVersionSchema)) dto: UploadVersionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.documentsService.uploadVersion(id, file, dto, user);
  }

  @Post('documents/:id/restore')
  @RequirePerms('docs:version:restore')
  @Audit({ module: 'docs:version', action: 'restore', targetType: 'doc_version' })
  @ApiOperation({ summary: '恢复历史版本（用旧内容生成新版本）' })
  @ApiBody({ schema: zodToOpenApi(restoreVersionSchema) })
  restore(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(restoreVersionSchema)) dto: RestoreVersionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.documentsService.restoreVersion(id, dto, user);
  }

  @Get('documents/:id/download')
  @RequirePerms('docs:document:download')
  @ApiOperation({ summary: '下载文档（默认当前版本，可指定 versionId）' })
  async download(
    @Param('id') id: string,
    @Query('versionId') versionId: string | undefined,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const startedAt = Date.now();
    try {
      const file = await this.documentsService.download(id, versionId, user);
      await this.auditService.record({
        module: 'docs:document',
        action: 'download',
        targetType: 'doc_version',
        targetId: file.versionId,
        description: `下载「${file.filename}」V${file.versionNo}`,
        requestMethod: req.method,
        requestUrl: req.originalUrl,
        actorId: user.id,
        actorName: user.email,
        ip: req.ip ?? null,
        userAgent: this.header(req, 'user-agent'),
        after: {
          documentId: id,
          versionId: file.versionId,
          versionNo: file.versionNo,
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
        module: 'docs:document',
        action: 'download',
        targetType: 'doc_version',
        targetId: versionId ?? id,
        description: '下载失败',
        requestMethod: req.method,
        requestUrl: req.originalUrl,
        actorId: user.id,
        actorName: user.email,
        ip: req.ip ?? null,
        userAgent: this.header(req, 'user-agent'),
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