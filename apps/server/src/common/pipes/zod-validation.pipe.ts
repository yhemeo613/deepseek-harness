import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import type { ArgumentMetadata } from '@nestjs/common';
import type { ZodType } from 'zod';

export interface FlatIssue {
  path: string;
  message: string;
  code: string;
}

/**
 * Zod 校验管道：以 zod schema 为 DTO 的唯一事实源（替代 class-validator）。
 *
 * 用法：
 *   @Body(new ZodValidationPipe(createUserSchema)) dto: CreateUserDto
 *
 * 校验失败抛 400，issues 进入统一响应的 errors 字段。
 */
@Injectable()
export class ZodValidationPipe<T extends ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown, metadata: ArgumentMetadata): T['_output'] {
    // @CurrentUser 等自定义参数装饰器不参与校验
    if (metadata.type === 'custom') return value as T['_output'];

    const result = this.schema.safeParse(value);
    if (!result.success) {
      const issues: FlatIssue[] = result.error.issues.map((issue) => ({
        path: issue.path.map(String).join('.') || '(root)',
        message: issue.message,
        code: issue.code,
      }));
      throw new BadRequestException({ message: '请求参数校验失败', issues });
    }
    return result.data;
  }
}
