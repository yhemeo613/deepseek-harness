import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { AuditContext, type AuditFields } from './audit.context.js';
import { AuditService } from './audit.service.js';
import { sanitize } from './sanitize.js';
import { AUDIT_KEY, type AuditMeta } from './audit.decorator.js';
import type { Env } from '../../config/env.schema.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

interface AuditedRequest {
  method: string;
  url?: string;
  originalUrl?: string;
  params?: Record<string, string>;
  body?: unknown;
  ip?: string;
  id?: string;
  user?: { id: string; email?: string };
  headers?: Record<string, string | string[] | undefined>;
}

/**
 * 全局审计拦截器：
 * - 默认只审计写请求（POST/PUT/PATCH/DELETE）；AUDIT_LOG_READS=true 时连读请求一起记录
 * - 在 AsyncLocalStorage 上下文中执行处理器，服务层可补充 targetId / before / after
 * - 成功与失败都落库；写日志异常只告警，不影响响应
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService<Env, true>,
  ) {}

  private get logReads(): boolean {
    return this.configService.get('AUDIT_LOG_READS', { infer: true });
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuditedRequest>();
    const method = (request.method ?? 'GET').toUpperCase();

    if (!this.logReads && !MUTATING_METHODS.has(method)) {
      return next.handle();
    }

    const meta = this.reflector.getAllAndOverride<AuditMeta | undefined>(AUDIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const handlerName = context.getHandler().name;
    const controllerName = context.getClass().name.replace(/Controller$/, '');

    const fields: AuditFields = {
      module: meta?.module ?? controllerName,
      action: meta?.action ?? handlerName,
      targetType: meta?.targetType,
      targetId: request.params?.id,
      description: meta?.description,
      actorId: request.user?.id,
      actorName: request.user?.email,
    };

    const startedAt = Date.now();

    return new Observable<unknown>((observer) => {
      AuditContext.run(fields, () => {
        next.handle().subscribe({
          next: (value) => observer.next(value),
          error: (error: unknown) => {
            void this.persist(request, fields, startedAt, error);
            observer.error(error);
          },
          complete: () => {
            void this.persist(request, fields, startedAt, null);
            observer.complete();
          },
        });
      });
    });
  }

  private async persist(
    request: AuditedRequest,
    fields: AuditFields,
    startedAt: number,
    error: unknown,
  ): Promise<void> {
    const errorMessage =
      error instanceof Error
        ? error.message
        : error
          ? String(error)
          : null;

    const forwardedFor = request.headers?.['x-forwarded-for'];
    const forwardedIp = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor?.split(',')[0];

    await this.auditService.record({
      module: fields.module ?? 'unknown',
      action: fields.action ?? 'unknown',
      targetType: fields.targetType ?? null,
      targetId: fields.targetId ?? request.params?.id ?? null,
      description: fields.description ?? null,
      requestMethod: (request.method ?? 'GET').toUpperCase(),
      requestUrl: request.originalUrl ?? request.url ?? '',
      requestId: request.id ?? null,
      actorId: fields.actorId ?? null,
      actorName: fields.actorName ?? null,
      ip: forwardedIp?.trim() || request.ip || null,
      userAgent: this.headerValue(request, 'user-agent'),
      body: sanitize(request.body),
      before: sanitize(fields.before),
      after: sanitize(fields.after),
      success: error === null,
      errorMessage,
      durationMs: Date.now() - startedAt,
    });
  }

  private headerValue(request: AuditedRequest, name: string): string | null {
    const value = request.headers?.[name];
    if (!value) return null;
    return Array.isArray(value) ? value.join(', ') : value;
  }
}