import { VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { TransformInterceptor } from './common/interceptors/transform.interceptor.js';
import type { Env } from './config/env.schema.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  // pino 结构化日志接管 Nest 内置 Logger
  const logger = app.get(Logger);
  app.useLogger(logger);

  const configService = app.get(ConfigService<Env, true>);
  const port = configService.get('PORT', { infer: true })!;
  const apiPrefix = configService.get('API_PREFIX', { infer: true })!;

  // /api/v1/... URI 版本化
  app.setGlobalPrefix(apiPrefix);
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  const corsOrigins = configService.get('CORS_ORIGINS', { infer: true })!;
  app.enableCors({
    origin: corsOrigins === '*' ? true : corsOrigins.split(',').map((o) => o.trim()),
    credentials: true,
  });

  app.useGlobalInterceptors(new TransformInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter());

  if (configService.get('SWAGGER_ENABLED', { infer: true })) {
    const swaggerPath = configService.get('SWAGGER_PATH', { infer: true })!;
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('DeepSeek Harness API')
        .setDescription('NestJS 生产级架构底座：Nest 12 + PostgreSQL + Prisma 7 + Redis + Zod')
        .setVersion('0.1.0')
        .addBearerAuth()
        .build(),
    );
    SwaggerModule.setup(swaggerPath, app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  // 优雅停机：触发 PrismaService/RedisService 的 onModuleDestroy
  app.enableShutdownHooks();

  await app.listen(port);
  logger.log(`HTTP 服务已启动: http://localhost:${port}/${apiPrefix}/v1`);
  if (configService.get('SWAGGER_ENABLED', { infer: true })) {
    logger.log(
      `Swagger 文档: http://localhost:${port}/${configService.get('SWAGGER_PATH', { infer: true })}`,
    );
  }
}

void bootstrap();
