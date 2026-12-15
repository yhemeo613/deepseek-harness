import {
  Catch,
  HttpStatus,
  PayloadTooLargeException,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import type { ApiEnvelope } from '../../common/interfaces/api-envelope.js';
import { ASSET_ERROR_CODES } from './assets.constants.js';

/**
 * Multer 的 `LIMIT_FILE_SIZE` 会被 Nest 转成无业务码的 PayloadTooLargeException。
 * 上传路由挂此过滤器，补齐 `DOCS_413_ASSET_TOO_LARGE`，保持与其他 docs 错误同构。
 */
@Catch(PayloadTooLargeException)
export class AssetTooLargeFilter implements ExceptionFilter<PayloadTooLargeException> {
  catch(exception: PayloadTooLargeException, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<{ id?: string }>();

    response.status(exception.getStatus()).json({
      code: HttpStatus.PAYLOAD_TOO_LARGE,
      errorCode: ASSET_ERROR_CODES.TOO_LARGE,
      message: '单张图片不能超过 5MB',
      data: null,
      errors: null,
      requestId: request.id ?? null,
      timestamp: new Date().toISOString(),
    } satisfies ApiEnvelope);
  }
}