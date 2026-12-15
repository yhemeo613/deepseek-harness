import { paginate, prismaSkipTake, pageQuerySchema } from './pagination.util.js';

describe('pagination util', () => {
  it('paginate：组装分页元信息', () => {
    const result = paginate([1, 2, 3], 45, 2, 20);
    expect(result.items).toEqual([1, 2, 3]);
    expect(result.meta).toEqual({
      page: 2,
      size: 20,
      total: 45,
      totalPages: 3,
      hasNext: true,
    });
  });

  it('paginate：末页 hasNext 为 false，空数据 totalPages 至少为 1', () => {
    expect(paginate([], 40, 2, 20).meta.hasNext).toBe(false);
    expect(paginate([], 0, 1, 20).meta.totalPages).toBe(1);
  });

  it('prismaSkipTake：page/size → skip/take', () => {
    expect(prismaSkipTake(1, 20)).toEqual({ skip: 0, take: 20 });
    expect(prismaSkipTake(3, 10)).toEqual({ skip: 20, take: 10 });
  });

  it('pageQuerySchema：字符串 query 被 coerce 且越界拒绝', () => {
    expect(pageQuerySchema.parse({ page: '2', size: '10' })).toEqual({ page: 2, size: 10 });
    expect(pageQuerySchema.parse({})).toEqual({ page: 1, size: 20 });
    expect(pageQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(pageQuerySchema.safeParse({ size: '101' }).success).toBe(false);
  });
});
