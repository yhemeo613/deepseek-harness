import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { Public } from '../common/decorators/public.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import type { Env } from '../config/env.schema.js';

/**
 * 健康检查：
 * - liveness：进程存活（不触碰依赖，供 K8s liveness probe）
 * - readiness：DB / Redis 连通性（供负载均衡与 K8s readiness probe）
 */
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly configService: ConfigService<Env, true>,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: '存活探针' })
  liveness() {
    return {
      status: 'ok' as const,
      env: this.configService.get('NODE_ENV', { infer: true }),
      uptimeSec: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('ready')
  @ApiOperation({ summary: '就绪探针（DB + Redis 连通性）' })
  async readiness() {
    const components = {
      database: await this.checkDatabase(),
      redis: await this.checkRedis(),
    };
    const unhealthy = Object.values(components).some((c) => c.status !== 'ok');
    if (unhealthy) {
      throw new ServiceUnavailableException({
        message: '依赖健康检查未通过',
        errors: components,
      });
    }
    return { status: 'ok' as const, components, timestamp: new Date().toISOString() };
  }

  private async checkDatabase() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok' as const };
    } catch (error) {
      return { status: 'down' as const, detail: (error as Error).message };
    }
  }

  private async checkRedis() {
    try {
      await this.redis.ping();
      return { status: 'ok' as const };
    } catch (error) {
      return { status: 'down' as const, detail: (error as Error).message };
    }
  }
}
