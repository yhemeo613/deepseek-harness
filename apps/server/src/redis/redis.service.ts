import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Env } from '../config/env.schema.js';

/**
 * Redis 服务：封装 ioredis 客户端，提供缓存 / 令牌存储 / 计数等常用操作。
 * 全局模块；高级用法可直接注入本服务后使用 .client。
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  readonly client: Redis;

  constructor(configService: ConfigService<Env, true>) {
    this.client = new Redis(configService.get('REDIS_URL', { infer: true })!, {
      maxRetriesPerRequest: 2,
    });
    this.client.on('error', (err) => {
      this.logger.error(`Redis 连接错误: ${err.message}`);
    });
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  /** 写入缓存；ttlSec 提供时使用 SETEX 过期语义 */
  async set(key: string, value: string, ttlSec?: number): Promise<void> {
    if (ttlSec != null) {
      await this.client.set(key, value, 'EX', ttlSec);
    } else {
      await this.client.set(key, value);
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (keys.length > 0) await this.client.del(...keys);
  }

  async exists(key: string): Promise<boolean> {
    return (await this.client.exists(key)) === 1;
  }

  /** 自增计数并设置首次过期（限流/幂等场景） */
  async incrWithTtl(key: string, ttlSec: number): Promise<number> {
    const count = await this.client.incr(key);
    if (count === 1) await this.client.expire(key, ttlSec);
    return count;
  }

  async ping(): Promise<'PONG'> {
    return this.client.ping();
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}
