import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, map } from 'rxjs';
import type { ApiEnvelope } from '../interfaces/api-envelope.js';

/**
 * 统一响应拦截器：将控制器返回值包装为 ApiEnvelope。
 * 错误路径由 AllExceptionsFilter 输出同构包络。
 */
@Injectable()
export class TransformInterceptor<T>
  implements NestInterceptor<T, ApiEnvelope<T>>
{
  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<ApiEnvelope<T>> {
    const request = context.switchToHttp().getRequest<{ id?: string }>();

    return next.handle().pipe(
      map((data) => ({
        code: 0,
        message: 'ok',
        data,
        errors: null,
        requestId: request.id ?? null,
        timestamp: new Date().toISOString(),
      })),
    );
  }
}
