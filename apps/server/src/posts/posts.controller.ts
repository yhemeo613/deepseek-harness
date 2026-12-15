import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { zodToOpenApi } from '../common/utils/zod-openapi.util.js';
import { PostsService } from './posts.service.js';
import {
  createPostSchema,
  listPostsQuerySchema,
  type CreatePostDto,
  type ListPostsQueryDto,
} from './dto/posts.dto.js';
import type { AuthUser } from '../auth/auth.types.js';

@ApiTags('posts')
@Controller('posts')
export class PostsController {
  constructor(private readonly postsService: PostsService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: '文章列表（公开，可按作者/发布状态过滤）' })
  @ApiQuery({ name: 'page', schema: { type: 'integer', minimum: 1 } })
  @ApiQuery({ name: 'size', schema: { type: 'integer', minimum: 1, maximum: 100 } })
  @ApiQuery({ name: 'authorId', required: false, schema: { type: 'string' } })
  @ApiQuery({ name: 'published', required: false, schema: { type: 'string', enum: ['true', 'false'] } })
  list(@Query(new ZodValidationPipe(listPostsQuerySchema)) query: ListPostsQueryDto) {
    return this.postsService.list(query);
  }

  @Public()
  @Get(':id')
  @ApiOperation({ summary: '文章详情（公开，含作者信息）' })
  findById(@Param('id', new ZodValidationPipe(z.string())) id: string) {
    return this.postsService.findById(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiBearerAuth()
  @ApiOperation({ summary: '创建文章（作者 = 当前用户）' })
  @ApiBody({ schema: zodToOpenApi(createPostSchema) })
  create(
    @Body(new ZodValidationPipe(createPostSchema)) dto: CreatePostDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.postsService.create(dto, user);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @ApiOperation({ summary: '更新文章（作者本人或管理员）' })
  @ApiBody({ schema: zodToOpenApi(createPostSchema.partial()) })
  update(
    @Param('id', new ZodValidationPipe(z.string())) id: string,
    @Body(new ZodValidationPipe(createPostSchema.partial())) dto: Partial<CreatePostDto>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.postsService.update(id, user, dto);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @ApiOperation({ summary: '删除文章（作者本人或管理员）' })
  remove(
    @Param('id', new ZodValidationPipe(z.string())) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.postsService.remove(id, user);
  }
}
