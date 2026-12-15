import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  UploadedFile,
  UseFilters,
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
import type { Response } from 'express';
import type { AuthUser } from '../../auth/auth.types.js';
import { Audit } from '../../common/audit/audit.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequirePerms } from '../../common/decorators/require-perms.decorator.js';
import { AssetTooLargeFilter } from './asset-too-large.filter.js';
import {
  ASSET_MAX_BYTES,
  ASSET_MIME_EXT,
  resolveAssetExt,
} from './assets.constants.js';
import { AssetsService, type UploadedImage } from './assets.service.js';

@ApiTags('docs')
@ApiBearerAuth()
@Controller('docs')
export class AssetsController {
  constructor(private readonly assetsService: AssetsService) {}

  @Post('spaces/:spaceId/assets')
  @HttpCode(HttpStatus.CREATED)
  @RequirePerms('docs:document:update')
  @Audit({ module: 'docs:asset', action: 'upload', targetType: 'doc_asset' })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: ASSET_MAX_BYTES },
      // MIME 白名单前移到 multer：不支持的类型不进入内存缓冲。
      fileFilter: (_request, file, callback) => {
        try {
          resolveAssetExt(file.mimetype);
          callback(null, true);
        } catch (error) {
          callback(error as Error, false);
        }
      },
    }),
  )
  @UseFilters(AssetTooLargeFilter)
  @ApiOperation({ summary: '上传富文本图片（png/jpeg/webp/gif，≤5MB，内容寻址）' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  upload(
    @Param('spaceId') spaceId: string,
    @UploadedFile() file: UploadedImage | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.assetsService.upload(spaceId, file, user);
  }

  @Get('spaces/:spaceId/assets/:sha256')
  @RequirePerms('docs:document:read')
  @ApiOperation({ summary: '读取富文本图片（校验空间读权限，长缓存）' })
  async read(
    @Param('spaceId') spaceId: string,
    @Param('sha256') sha256: string,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ): Promise<void> {
    const asset = await this.assetsService.getAsset(spaceId, sha256, user);

    // 只回写受支持的图片类型，避免历史脏数据造成响应头注入。
    const contentType = Object.prototype.hasOwnProperty.call(
      ASSET_MIME_EXT,
      asset.mimeType,
    )
      ? asset.mimeType
      : 'application/octet-stream';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(asset.size));
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(asset.buffer);
  }
}