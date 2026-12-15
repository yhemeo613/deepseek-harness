import { SetMetadata } from '@nestjs/common';

export const AUDIT_KEY = 'audit_meta';

export interface AuditMeta {
  /** 业务模块，如 system:user */
  module: string;
  /** 动作；缺省取处理方法名 */
  action?: string;
  /** 目标实体类型，如 user / role */
  targetType?: string;
  /** 人类可读描述 */
  description?: string;
}

/**
 * 标注需要审计的写操作（读操作默认不记录，可用 AUDIT_LOG_READS 打开）：
 *
 *   @Audit({ module: 'system:user', action: 'create', targetType: 'user' })
 */
export const Audit = (meta: AuditMeta) => SetMetadata(AUDIT_KEY, meta);