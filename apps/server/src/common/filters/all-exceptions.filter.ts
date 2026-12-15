import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { ApiEnvelope } from '../interfaces/api-envelope.js';
import type { Response } from 'express';

/** Prisma 已知请求错误 → HTTP 语义映射 */
function mapPrismaError(exception: Prisma.PrismaClientKnownRequestError): {
  status: number;
  message: string;
} | null {
  switch (exception.code) {
    case 'P2002':
      return { status: 409, message: '唯一约束冲突：记录已存在' };
    case 'P2025':
      return { status: 404, message: '目标记录不存在' };
    case 'P2003':
      return { status: 409, message: '外键约束失败：关联记录不存在' };
    default:
      return null;
  }
}

/**
 * 全局异常过滤器：任何错误统一转换为 ApiEnvelope，绝不让默认错误页泄漏。
 * - HttpException：取自身 message/issues
 * - Prisma 已知错误：映射为 409/404
 * - 未知错误：500，仅记录日志不外泄堆栈
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<{ id?: string; url?: string; method?: string }>();

    let status = 500;
    let message = '服务器内部错误';
    let errorCode: string | null = null;
    let errors: ApiEnvelope['errors'] = null;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const b = body as Record<string, unknown>;
        if (typeof b.code === 'string') {
          errorCode = b.code;
        }
        message = (b.message as string) ?? exception.message;
        if (b.issues) {
          errors = b.issues as ApiEnvelope['errors'];
        } else if (b.errors) {
          errors = b.errors as ApiEnvelope['errors'];
        } else if (Array.isArray(b.message)) {
          // class-validator 风格的 message 数组兼容
          errors = b.message as ApiEnvelope['errors'];
        }
      }
    } else if (
      exception instanceof Prisma.PrismaClientKnownRequestError
    ) {
      const mapped = mapPrismaError(exception);
      if (mapped) {
        status = mapped.status;
        message = mapped.message;
      } else {
        this.logger.error(
          `Prisma 错误 ${exception.code}: ${exception.message}`,
          exception.stack,
        );
      }
    } else {
      this.logger.error(
        `未处理异常: ${exception instanceof Error ? exception.message : String(exception)}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    response.status(status).json({
      code: status,
      errorCode,
      message,
      data: null,
      errors,
      requestId: request.id ?? null,
      timestamp: new Date().toISOString(),
    } satisfies ApiEnvelope);
  }
}
