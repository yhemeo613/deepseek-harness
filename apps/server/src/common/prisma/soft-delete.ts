import { Prisma } from '../../generated/prisma/client.js';
import { AuditContext } from '../audit/audit.context.js';

/**
 * 软删除封装。
 *
 * 设计：
 * 1. 读操作自动附加 deletedAt 为空的条件 —— 业务代码无需关心过滤；
 * 2. 对启用软删除的模型，物理 delete 直接拒绝，强制走 softDelete()；
 * 3. 绑定表（sys_user_role / sys_role_menu / doc_space_member）是纯关系，保留物理删除；
 * 4. 审计日志表 log_oper 不参与软删除；
 * 5. 文档平台的空间/目录/文档走软删除，回收站清空时由专用 purge 流程绕过。
 */

export const SOFT_DELETE_MODELS = new Set<string>([
  'Organization',
  'User',
  'Role',
  'Permission',
  'Post',
  'DocSpace',
  'DocFolder',
  'DocDocument',
]);

/** 需要审计四件套（createdAt/createdBy/deletedAt/deletedBy）的模型 */
export const AUDITED_MODELS = new Set<string>([
  ...SOFT_DELETE_MODELS,
  'UserRoleBinding',
  'RolePermissionBinding',
  'DocSpaceMember',
]);

const READ_OPERATIONS = new Set<string>([
  'findMany',
  'findFirst',
  'findFirstOrThrow',
  'findUnique',
  'findUniqueOrThrow',
  'count',
  'aggregate',
  'groupBy',
]);

const DELETE_OPERATIONS = new Set<string>(['delete', 'deleteMany']);

const CREATE_OPERATIONS = new Set<string>(['create', 'createMany', 'createManyAndReturn']);

/**
 * 为写入数据注入 createdBy（显式传入优先，不被覆盖）。
 * 纯函数，便于单测。
 */
export function injectCreatedBy<T extends Record<string, unknown>>(
  payload: T | T[] | undefined,
  actorId?: string,
): T | T[] | undefined {
  const actor = actorId ?? 'system';
  if (payload === undefined) return payload;
  if (Array.isArray(payload)) {
    return payload.map((row) => ({ createdBy: actor, ...row }));
  }
  return { createdBy: actor, ...payload };
}

export class HardDeleteForbiddenError extends Error {
  constructor(model: string) {
    super(
      model +
        ' 已启用软删除，禁止物理删除；请使用 softDelete() 或明确的管理员清理流程',
    );
    this.name = 'HardDeleteForbiddenError';
  }
}

/** Prisma 客户端扩展：读过滤 + 物理删除拦截 */
export const withSoftDelete = Prisma.defineExtension({
  name: 'softDelete',
  query: {
    $allModels: {
      async $allOperations(ctx) {
        const model: string = ctx.model;
        const operation: string = ctx.operation;
        const input = ctx.args as {
          where?: Record<string, unknown>;
          data?: Record<string, unknown> | Array<Record<string, unknown>>;
        };
        const proceed = ctx.query;

        if (DELETE_OPERATIONS.has(operation) && SOFT_DELETE_MODELS.has(model)) {
          throw new HardDeleteForbiddenError(model);
        }

        if (CREATE_OPERATIONS.has(operation) && AUDITED_MODELS.has(model)) {
          input.data = injectCreatedBy(input.data, AuditContext.actorId());
        }

        if (READ_OPERATIONS.has(operation) && SOFT_DELETE_MODELS.has(model)) {
          input.where = { ...(input.where ?? {}), deletedAt: null };
        }

        return proceed(input);
      },
    },
  },
});

export interface SoftDeleteDelegate {
  update(args: {
    where: { id: string };
    data: Record<string, unknown>;
  }): Promise<unknown>;
}

/** 逻辑删除单条记录：写入 deletedAt / deletedBy */
export async function softDelete<T extends SoftDeleteDelegate>(
  delegate: T,
  id: string,
  actorId?: string,
): Promise<Awaited<ReturnType<T['update']>>> {
  return delegate.update({
    where: { id },
    data: {
      deletedAt: new Date(),
      deletedBy: actorId ?? AuditContext.actorId() ?? 'system',
    },
  }) as Promise<Awaited<ReturnType<T['update']>>>;
}