import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { softDelete } from '../common/prisma/soft-delete.js';
import { paginate, prismaSkipTake, type PageResult } from '../common/utils/pagination.util.js';
import { toPublicUser } from './users.mapper.js';
import type { PublicUserDto } from '../auth/auth.constants.js';
import type { ListUsersQueryDto, UpdateUserDto } from './dto/users.dto.js';
import type { UserRole } from '../generated/prisma/client.js';

const USER_CACHE_TTL_SEC = 60;
const userCacheKey = (id: string) => `cache:user:${id}`;

/**
 * 用户服务：演示「读缓存 + 写失效」的 Redis 缓存模式，
 * 以及分页查询、越权防护（本人或管理员）。
 */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async list(query: ListUsersQueryDto): Promise<PageResult<PublicUserDto>> {
    const { skip, take } = prismaSkipTake(query.page, query.size);
    const where = {
      ...(query.q
        ? {
            OR: [
              { email: { contains: query.q, mode: 'insensitive' as const } },
              { name: { contains: query.q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
      ...(query.role ? { role: query.role satisfies UserRole } : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({ where, skip, take, orderBy: { createdAt: 'desc' } }),
      this.prisma.user.count({ where }),
    ]);
    return paginate(items.map(toPublicUser), total, query.page, query.size);
  }

  /** 带缓存查询：Redis 命中直接返回，未命中回源 Prisma 并写缓存 */
  async findById(id: string): Promise<PublicUserDto> {
    const cached = await this.redis.get(userCacheKey(id));
    if (cached) {
      return JSON.parse(cached) as PublicUserDto;
    }

    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new NotFoundException('用户不存在');
    }
    const dto = toPublicUser(user);
    await this.redis.set(userCacheKey(id), JSON.stringify(dto), USER_CACHE_TTL_SEC);
    return dto;
  }

  /** 越权防护：非管理员只能改自己 */
  private assertCanModify(actorId: string, actorRole: UserRole, targetId: string): void {
    if (actorRole !== 'ADMIN' && actorId !== targetId) {
      throw new NotFoundException('用户不存在'); // 不向普通用户暴露他人资源的存在性
    }
  }

  async update(
    id: string,
    dto: UpdateUserDto,
    actor: { id: string; role: UserRole },
  ): Promise<PublicUserDto> {
    this.assertCanModify(actor.id, actor.role, id);

    // 特权字段仅管理员可改（schema 层不区分，服务层强制）
    if ((dto.role !== undefined || dto.isActive !== undefined) && actor.role !== 'ADMIN') {
      throw new NotFoundException('用户不存在');
    }

    const user = await this.prisma.user
      .update({ where: { id }, data: dto })
      .catch(() => {
        throw new NotFoundException('用户不存在');
      });

    await this.redis.del(userCacheKey(id)); // 写后失效
    return toPublicUser(user);
  }

  async remove(id: string): Promise<{ id: string }> {
    // 逻辑删除：保留行，仅写 deletedAt / deletedBy
    await softDelete(this.prisma.user, id).catch(() => {
      throw new NotFoundException('用户不存在');
    });
    await this.redis.del(userCacheKey(id));
    return { id };
  }
}
