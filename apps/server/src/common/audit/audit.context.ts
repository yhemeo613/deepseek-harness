import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * 审计上下文：用 AsyncLocalStorage 在一次请求内传递可变的审计字段。
 *
 * 拦截器在请求开始时建立上下文；服务层可随时补全目标 ID 与前后快照：
 *   AuditContext.set({ targetId: user.id, before, after });
 * 请求结束时拦截器读取最终字段统一落库。
 */
export interface AuditFields {
  module?: string;
  action?: string;
  targetType?: string;
  targetId?: string;
  description?: string;
  before?: unknown;
  after?: unknown;
  /** 当前操作人（由拦截器从 req.user 注入） */
  actorId?: string;
  actorName?: string;
}

const storage = new AsyncLocalStorage<AuditFields>();

export const AuditContext = {
  run<T>(initial: AuditFields, fn: () => T): T {
    return storage.run(initial, fn);
  },

  current(): AuditFields | undefined {
    return storage.getStore();
  },

  /** 无上下文时静默忽略（例如定时任务、脚本调用） */
  set(patch: Partial<AuditFields>): void {
    const store = storage.getStore();
    if (store) Object.assign(store, patch);
  },

  /** 只取当前操作人（软删除写入 deletedBy 时使用） */
  actorId(): string | undefined {
    return storage.getStore()?.actorId;
  },
} as const;