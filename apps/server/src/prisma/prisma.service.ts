import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { withSoftDelete } from '../common/prisma/soft-delete.js';
import type { Env } from '../config/env.schema.js';

/**
 * Prisma 服务（Prisma 7 driver-adapter 模式）。
 *
 * 对外暴露的是**扩展后的客户端**：读操作自动过滤软删除、物理删除被拦截。
 * 通过 getter 转发模型委托，业务代码写法保持 `this.prisma.user.findMany(...)` 不变。
 */
function createClient(connectionString: string) {
  const base = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  return base.$extends(withSoftDelete);
}

export type ExtendedPrismaClient = ReturnType<typeof createClient>;

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  readonly client: ExtendedPrismaClient;

  constructor(configService: ConfigService<Env, true>) {
    this.client = createClient(configService.get('DATABASE_URL', { infer: true })!);
  }

  get organization(): ExtendedPrismaClient['organization'] {
    return this.client.organization;
  }

  get user(): ExtendedPrismaClient['user'] {
    return this.client.user;
  }

  get role(): ExtendedPrismaClient['role'] {
    return this.client.role;
  }

  get permission(): ExtendedPrismaClient['permission'] {
    return this.client.permission;
  }

  get userRoleBinding(): ExtendedPrismaClient['userRoleBinding'] {
    return this.client.userRoleBinding;
  }

  get rolePermissionBinding(): ExtendedPrismaClient['rolePermissionBinding'] {
    return this.client.rolePermissionBinding;
  }

  get post(): ExtendedPrismaClient['post'] {
    return this.client.post;
  }

  get logOper(): ExtendedPrismaClient['logOper'] {
    return this.client.logOper;
  }

  get $transaction(): ExtendedPrismaClient['$transaction'] {
    return this.client.$transaction.bind(this.client) as ExtendedPrismaClient['$transaction'];
  }

  get $queryRaw(): ExtendedPrismaClient['$queryRaw'] {
    return this.client.$queryRaw.bind(this.client) as ExtendedPrismaClient['$queryRaw'];
  }

  async onModuleInit(): Promise<void> {
    await this.client.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }
}