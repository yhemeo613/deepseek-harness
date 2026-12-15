import { z } from 'zod';

/** 分页查询公共 schema（字符串 query 经 coerce 转数字） */
export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(20),
});

export type PageQuery = z.infer<typeof pageQuerySchema>;

export interface PageMeta {
  page: number;
  size: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
}

export interface PageResult<T> {
  items: T[];
  meta: PageMeta;
}

/** 组装统一分页结构 */
export function paginate<T>(items: T[], total: number, page: number, size: number): PageResult<T> {
  const totalPages = Math.max(1, Math.ceil(total / size));
  return {
    items,
    meta: { page, size, total, totalPages, hasNext: page * size < total },
  };
}

/** page/size → prisma skip/take */
export function prismaSkipTake(page: number, size: number): { skip: number; take: number } {
  return { skip: (page - 1) * size, take: size };
}
