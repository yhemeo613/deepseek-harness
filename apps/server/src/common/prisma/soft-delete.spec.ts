import { describe, expect, it, jest } from '@jest/globals';
import { AuditContext } from '../audit/audit.context.js';
import {
  AUDITED_MODELS,
  HardDeleteForbiddenError,
  SOFT_DELETE_MODELS,
  injectCreatedBy,
  softDelete,
} from './soft-delete.js';

function buildDelegate() {
  return {
    update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({
      id: where.id,
      ...data,
    })),
  };
}

describe('softDelete 封装', () => {
  it('覆盖模型清单：五个实体参与软删除，绑定表与日志表不参与', () => {
    expect(SOFT_DELETE_MODELS.has('User')).toBe(true);
    expect(SOFT_DELETE_MODELS.has('Organization')).toBe(true);
    expect(SOFT_DELETE_MODELS.has('Role')).toBe(true);
    expect(SOFT_DELETE_MODELS.has('Permission')).toBe(true);
    expect(SOFT_DELETE_MODELS.has('Post')).toBe(true);
    expect(SOFT_DELETE_MODELS.has('UserRoleBinding')).toBe(false);
    expect(SOFT_DELETE_MODELS.has('LogOper')).toBe(false);
  });

  it('写入 deletedAt 与 deletedBy，不改动其他字段', async () => {
    const delegate = buildDelegate();
    await softDelete(delegate, 'u-1', 'admin-1');

    const arg = (delegate.update as unknown as jest.Mock).mock.calls[0][0] as {
      where: { id: string };
      data: { deletedAt: Date; deletedBy: string };
    };
    expect(arg.where.id).toBe('u-1');
    expect(arg.data.deletedAt).toBeInstanceOf(Date);
    expect(arg.data.deletedBy).toBe('admin-1');
    expect(Object.keys(arg.data).sort()).toEqual(['deletedAt', 'deletedBy']);
  });

  it('未显式传操作人时，取审计上下文中的当前用户', async () => {
    const delegate = buildDelegate();
    await AuditContext.run({ actorId: 'ctx-user' }, () => softDelete(delegate, 'u-2'));

    const arg = (delegate.update as unknown as jest.Mock).mock.calls[0][0] as {
      data: { deletedBy: string };
    };
    expect(arg.data.deletedBy).toBe('ctx-user');
  });

  it('无上下文且无入参时回退为 system', async () => {
    const delegate = buildDelegate();
    await softDelete(delegate, 'u-3');

    const arg = (delegate.update as unknown as jest.Mock).mock.calls[0][0] as {
      data: { deletedBy: string };
    };
    expect(arg.data.deletedBy).toBe('system');
  });

  it('物理删除被拒绝的错误类型可识别', () => {
    const error = new HardDeleteForbiddenError('User');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('HardDeleteForbiddenError');
    expect(error.message).toContain('软删除');
  });
});

describe('审计四件套：createdBy 注入', () => {
  it('七张业务表全部纳入审计模型清单', () => {
    for (const model of [
      'Organization',
      'User',
      'Role',
      'Permission',
      'Post',
      'UserRoleBinding',
      'RolePermissionBinding',
    ]) {
      expect(AUDITED_MODELS.has(model)).toBe(true);
    }
  });

  it('单条创建：注入当前操作人', () => {
    const result = injectCreatedBy({ email: 'a@b.com' }, 'admin-1');
    expect(result).toEqual({ createdBy: 'admin-1', email: 'a@b.com' });
  });

  it('批量创建：每一行都注入', () => {
    const result = injectCreatedBy([{ roleId: 'r1' }, { roleId: 'r2' }], 'admin-1');
    expect(result).toEqual([
      { createdBy: 'admin-1', roleId: 'r1' },
      { createdBy: 'admin-1', roleId: 'r2' },
    ]);
  });

  it('显式 createdBy 优先，不被覆盖', () => {
    const result = injectCreatedBy({ createdBy: 'importer', name: 'x' }, 'admin-1');
    expect(result).toEqual({ createdBy: 'importer', name: 'x' });
  });

  it('无操作人时回退 system', () => {
    const result = injectCreatedBy({ name: 'x' });
    expect(result).toEqual({ createdBy: 'system', name: 'x' });
  });

  it('不修改入参对象', () => {
    const input = { name: 'x' };
    injectCreatedBy(input, 'admin-1');
    expect(input).toEqual({ name: 'x' });
  });
});