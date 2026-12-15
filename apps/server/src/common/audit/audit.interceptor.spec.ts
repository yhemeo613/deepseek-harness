import { describe, expect, it, jest } from '@jest/globals';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { firstValueFrom, of, throwError } from 'rxjs';
import type { ConfigService } from '@nestjs/config';
import type { Reflector } from '@nestjs/core';
import { AuditInterceptor } from './audit.interceptor.js';
import type { AuditService } from './audit.service.js';
import type { Env } from '../../config/env.schema.js';

interface RequestStub {
  method: string;
  url: string;
  originalUrl: string;
  params: Record<string, string>;
  body: Record<string, unknown>;
  ip: string;
  id: string;
  user?: { id: string; email: string };
  headers: Record<string, string>;
}

function setup(options?: { meta?: unknown; method?: string; fail?: boolean; logReads?: boolean }) {
  const request: RequestStub = {
    method: options?.method ?? 'POST',
    url: '/api/v1/system/users',
    originalUrl: '/api/v1/system/users?x=1',
    params: {},
    body: { email: 'a@b.com', password: 'plain', nested: { refreshToken: 't' } },
    ip: '127.0.0.1',
    id: 'req-1',
    user: { id: 'u-1', email: 'admin@example.com' },
    headers: { 'user-agent': 'jest-agent' },
  };

  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => function create() {},
    getClass: () => class SystemUsersController {},
  } as unknown as ExecutionContext;

  const next: CallHandler = {
    handle: () => (options?.fail ? throwError(() => new Error('boom')) : of({ ok: true })),
  };

  const reflector = {
    getAllAndOverride: jest.fn(() => options?.meta),
  } as unknown as Reflector;

  const auditService = {
    record: jest.fn(async () => undefined),
  } as unknown as AuditService;

  const configService = {
    get: jest.fn(() => options?.logReads ?? false),
  } as unknown as ConfigService<Env, true>;

  const interceptor = new AuditInterceptor(reflector, auditService, configService);
  return { interceptor, context, next, auditService };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('AuditInterceptor', () => {
  it('写请求成功后落库：模块/动作/操作人/目标/脱敏 body', async () => {
    const { interceptor, context, next, auditService } = setup({
      meta: { module: 'system:user', action: 'create', targetType: 'user' },
    });

    await firstValueFrom(interceptor.intercept(context, next));
    await flush();

    const record = (auditService.record as unknown as jest.Mock).mock.calls[0][0] as Record<
      string,
      any
    >;
    expect(record.module).toBe('system:user');
    expect(record.action).toBe('create');
    expect(record.targetType).toBe('user');
    expect(record.actorId).toBe('u-1');
    expect(record.actorName).toBe('admin@example.com');
    expect(record.requestMethod).toBe('POST');
    expect(record.success).toBe(true);
    expect(record.body.password).toBe('[REDACTED]');
    expect(record.body.nested.refreshToken).toBe('[REDACTED]');
    expect(record.body.email).toBe('a@b.com');
  });

  it('失败请求同样落库，success=false 且带错误信息', async () => {
    const { interceptor, context, next, auditService } = setup({
      meta: { module: 'system:user', action: 'delete', targetType: 'user' },
      fail: true,
    });

    await expect(firstValueFrom(interceptor.intercept(context, next))).rejects.toThrow('boom');
    await flush();

    const record = (auditService.record as unknown as jest.Mock).mock.calls[0][0] as Record<
      string,
      any
    >;
    expect(record.success).toBe(false);
    expect(record.errorMessage).toBe('boom');
  });

  it('默认不记录读请求', async () => {
    const { interceptor, context, next, auditService } = setup({ method: 'GET' });
    await firstValueFrom(interceptor.intercept(context, next));
    await flush();
    expect(auditService.record).not.toHaveBeenCalled();
  });

  it('AUDIT_LOG_READS=true 时读请求也记录', async () => {
    const { interceptor, context, next, auditService } = setup({
      method: 'GET',
      logReads: true,
    });
    await firstValueFrom(interceptor.intercept(context, next));
    await flush();
    expect(auditService.record).toHaveBeenCalled();
  });

  it('缺省元数据时用控制器名与方法名兜底', async () => {
    const { interceptor, context, next, auditService } = setup({ meta: undefined });
    await firstValueFrom(interceptor.intercept(context, next));
    await flush();

    const record = (auditService.record as unknown as jest.Mock).mock.calls[0][0] as Record<
      string,
      any
    >;
    expect(record.module).toBe('SystemUsers');
    expect(record.action).toBe('create');
  });
});