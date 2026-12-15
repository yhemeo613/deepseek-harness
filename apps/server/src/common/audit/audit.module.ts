import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuditService } from './audit.service.js';
import { AuditInterceptor } from './audit.interceptor.js';

/**
 * 审计模块：全局注册 AuditService 与 AuditInterceptor。
 * 是否记录读请求由 AUDIT_LOG_READS 控制（默认 false，避免日志爆炸）。
 */
@Global()
@Module({
  providers: [AuditService, { provide: APP_INTERCEPTOR, useClass: AuditInterceptor }],
  exports: [AuditService],
})
export class AuditModule {}