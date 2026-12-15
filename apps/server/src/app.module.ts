import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { envValidationOptions } from './config/env.validation.js';
import type { Env } from './config/env.schema.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './redis/redis.module.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { PostsModule } from './posts/posts.module.js';
import { SystemModule } from './system/system.module.js';
import { DocsModule } from './docs/docs.module.js';
import { AuditModule } from './common/audit/audit.module.js';

/**
 * 根模块装配：
 * - Prisma / Redis 为全局模块，业务模块直接注入
 * - 认证守卫经 AuthModule 的 APP_GUARD 全局生效
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: envValidationOptions,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<Env, true>) => ({
        pinoHttp: {
          level: configService.get('LOG_LEVEL', { infer: true }),
          // 每个请求生成链路 ID，贯穿日志与响应包络
          genReqId: () => randomUUID(),
          transport: configService.get('LOG_PRETTY', { infer: true })
            ? {
                target: 'pino-pretty',
                options: { singleLine: true, translateTime: 'SYS:HH:MM:ss.l' },
              }
            : undefined,
          redact: {
            paths: ['req.headers.authorization', 'req.body.password', 'req.body.refreshToken'],
            censor: '[REDACTED]',
          },
          autoLogging: {
            ignore: (request) => request.url?.includes('/health') ?? false,
          },
        },
      }),
    }),
    PrismaModule,
    RedisModule,
    AuditModule,
    HealthModule,
    AuthModule,
    UsersModule,
    PostsModule,
    SystemModule,
    DocsModule,
  ],
})
export class AppModule {}
