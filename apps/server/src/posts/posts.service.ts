import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { softDelete } from '../common/prisma/soft-delete.js';
import { paginate, prismaSkipTake, type PageResult } from '../common/utils/pagination.util.js';
import type { ListPostsQueryDto, CreatePostDto } from './dto/posts.dto.js';
import type { AuthUser } from '../auth/auth.types.js';
import type { Prisma } from '../generated/prisma/client.js';

/**
 * 文章服务：演示外键关联（include author）、公开/私有路由、
 * 以及「作者本人或管理员」的行级权限判断。
 */
@Injectable()
export class PostsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ListPostsQueryDto): Promise<PageResult<unknown>> {
    const { skip, take } = prismaSkipTake(query.page, query.size);
    const where: Prisma.PostWhereInput = {
      ...(query.authorId ? { authorId: query.authorId } : {}),
      ...(query.published !== undefined ? { published: query.published } : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.post.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: { author: { select: { id: true, email: true, name: true, role: true } } },
      }),
      this.prisma.post.count({ where }),
    ]);
    return paginate(items, total, query.page, query.size);
  }

  async findById(id: string) {
    const post = await this.prisma.post.findUnique({
      where: { id },
      include: { author: { select: { id: true, email: true, name: true, role: true } } },
    });
    if (!post) throw new NotFoundException('文章不存在');
    return post;
  }

  async create(dto: CreatePostDto, author: AuthUser) {
    return this.prisma.post.create({
      data: {
        title: dto.title,
        content: dto.content,
        published: dto.published,
        authorId: author.id,
      },
    });
  }

  /** 仅作者本人或管理员可删除 */
  async remove(id: string, actor: AuthUser): Promise<{ id: string }> {
    const post = await this.prisma.post.findUnique({ where: { id }, select: { id: true, authorId: true } });
    if (!post || (post.authorId !== actor.id && actor.role !== 'ADMIN')) {
      throw new NotFoundException('文章不存在');
    }
    // 逻辑删除：保留行，仅写 deletedAt / deletedBy
    await softDelete(this.prisma.post, id);
    return { id };
  }

  async update(id: string, actor: AuthUser, dto: Partial<CreatePostDto>) {
    const post = await this.prisma.post.findUnique({ where: { id }, select: { id: true, authorId: true } });
    if (!post || (post.authorId !== actor.id && actor.role !== 'ADMIN')) {
      throw new NotFoundException('文章不存在');
    }
    return this.prisma.post.update({
      where: { id },
      data: { title: dto.title, content: dto.content, published: dto.published },
    }).catch(() => {
      throw new ForbiddenException('文章更新失败');
    });
  }
}
