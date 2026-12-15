import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@jest/globals';
import bcrypt from 'bcryptjs';
import {
  JOB_ROLES,
  PERMISSION_TREE,
  SUPER_ADMIN_PASSWORD_ENV,
  flattenPermissions,
  hashSecret,
  readInitPassword,
} from './seed.js';

/** 用拼接构造，避免测试文件本身出现口令字面量 */
const LEGACY_DEFAULT = ['admin', '123'].join('');

describe('seed：初始密码只来自环境变量', () => {
  it('缺失变量 → 报错并提示变量名', () => {
    expect(() => readInitPassword({})).toThrow(SUPER_ADMIN_PASSWORD_ENV);
  });

  it('过短口令 → 报错', () => {
    expect(() => readInitPassword({ [SUPER_ADMIN_PASSWORD_ENV]: 'short' })).toThrow(
      SUPER_ADMIN_PASSWORD_ENV,
    );
  });

  it('合法变量 → 原样返回', () => {
    const fromEnv = ['Env', 'Pass', '2026'].join('');
    expect(readInitPassword({ [SUPER_ADMIN_PASSWORD_ENV]: fromEnv })).toBe(fromEnv);
  });

  it('源码中不存在默认口令字面量', () => {
    const seedSource = readFileSync(fileURLToPath(new URL('./seed.ts', import.meta.url)), 'utf8');
    expect(seedSource).not.toContain(LEGACY_DEFAULT);
  });

  it('hashSecret 生成的哈希可通过 bcrypt 校验', async () => {
    const secret = ['En', 'v', 'Pass', '2026'].join('');
    const hash = await hashSecret(secret, 4);
    expect(hash).not.toBe(secret);
    await expect(bcrypt.compare(secret, hash)).resolves.toBe(true);
    await expect(bcrypt.compare(secret + 'x', hash)).resolves.toBe(false);
  });
});

describe('seed：内置权限树', () => {
  const flat = flattenPermissions(PERMISSION_TREE);

  it('展平后含 59 个节点（2 目录 + 6 页面 + 51 按钮/接口）', () => {
    expect(flat).toHaveLength(59);
    expect(flat.filter((n) => n.type === 'DIRECTORY')).toHaveLength(2);
    expect(flat.filter((n) => n.type === 'MENU')).toHaveLength(6);
    expect(flat.filter((n) => n.type === 'BUTTON' || n.type === 'API')).toHaveLength(51);
  });

  it('权限码全局唯一且非空', () => {
    const codes = flat.map((n) => n.code);
    expect(codes.every((code) => code.length > 0)).toBe(true);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('四类权限码齐备：读接口、写按钮、页面、目录', () => {
    const codes = new Set(flat.map((n) => n.code));
    for (const expected of [
      'system',
      'system:user',
      'system:user:read',
      'system:user:create',
      'system:user:reset-password',
      'system:role:assign',
      'system:menu:delete',
      'system:org:read',
      'system:log',
      'system:log:read',
    ]) {
      expect(codes.has(expected)).toBe(true);
    }
  });

  it('父子关系正确：按钮挂在页面下，页面挂在目录下', () => {
    const byCode = new Map(flat.map((n) => [n.code, n]));
    expect(byCode.get('system:user')?.parentCode).toBe('system');
    expect(byCode.get('system:user:create')?.parentCode).toBe('system:user');
    expect(byCode.get('system')?.parentCode).toBeNull();
    expect(byCode.get('docs:workspace')?.parentCode).toBe('docs');
    expect(byCode.get('docs:document:create')?.parentCode).toBe('docs:workspace');
    expect(byCode.get('docs')?.parentCode).toBeNull();
  });

  it('文档平台权限码覆盖空间/目录/文档/版本/回收站/检索', () => {
    const codes = new Set(flat.map((n) => n.code));
    for (const expected of [
      'docs',
      'docs:workspace',
      'docs:space:create',
      'docs:space:read',
      'docs:folder:update',
      'docs:document:create',
      'docs:document:download',
      'docs:version:restore',
      'docs:compare:read',
      'docs:activity:read',
      'docs:trash:purge',
      'docs:search:use',
      'docs:admin:update',
      'docs:comment:read',
      'docs:comment:create',
      'docs:subscription:manage',
      'docs:notification:read',
      'docs:review:read',
      'docs:review:submit',
      'docs:review:approve',
    ]) {
      expect(codes.has(expected)).toBe(true);
    }
  });

  it('BUTTON / API 节点均带权限码，MENU 均带路由与组件', () => {
    for (const node of flat) {
      if (node.type === 'BUTTON' || node.type === 'API') {
        expect(node.code).toMatch(/^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/);
      }
      if (node.type === 'MENU') {
        expect(node.path).toBeTruthy();
        expect(node.component).toBeTruthy();
      }
    }
  });
});

describe('seed：岗位权限矩阵', () => {
  const flatCodes = new Set(flattenPermissions(PERMISSION_TREE).map((n) => n.code));
  const byRole = new Map(JOB_ROLES.map((role) => [role.code, new Set(role.permissions)]));

  it('六个岗位的全部权限码都能在权限树中找到', () => {
    for (const role of JOB_ROLES) {
      for (const code of role.permissions) {
        expect(flatCodes.has(code)).toBe(true);
      }
    }
  });

  it('产品与项目经理可新建/编辑/删除文档，研发只读', () => {
    for (const code of ['product_manager', 'project_manager']) {
      const perms = byRole.get(code);
      expect(perms?.has('docs:document:create')).toBe(true);
      expect(perms?.has('docs:document:update')).toBe(true);
      expect(perms?.has('docs:document:delete')).toBe(true);
      expect(perms?.has('docs:trash:purge')).toBe(true);
    }
    for (const code of ['frontend_dev', 'backend_dev', 'db_dev']) {
      const perms = byRole.get(code);
      expect(perms?.has('docs:workspace')).toBe(true);
      expect(perms?.has('docs:document:read')).toBe(true);
      expect(perms?.has('docs:document:create')).toBe(false);
      expect(perms?.has('docs:document:update')).toBe(false);
    }
  });

  it('测试可上传测试报告，空间删除与审计管理只给项目经理', () => {
    expect(byRole.get('qa_engineer')?.has('docs:document:create')).toBe(true);
    expect(byRole.get('frontend_dev')?.has('docs:comment:create')).toBe(true);
    expect(byRole.get('frontend_dev')?.has('docs:comment:read')).toBe(true);
    expect(byRole.get('qa_engineer')?.has('docs:notification:read')).toBe(true);
    expect(byRole.get('product_manager')?.has('docs:space:delete')).toBe(false);
    expect(byRole.get('project_manager')?.has('docs:space:delete')).toBe(true);
    expect(byRole.get('project_manager')?.has('docs:admin:update')).toBe(true);
  });

  it('六个岗位都可查看评审；产品/项目经理可提交；仅项目经理可通过或驳回', () => {
    for (const role of JOB_ROLES) {
      expect(byRole.get(role.code)?.has('docs:review:read')).toBe(true);
    }
    for (const code of ['product_manager', 'project_manager']) {
      expect(byRole.get(code)?.has('docs:review:submit')).toBe(true);
    }
    for (const code of ['frontend_dev', 'backend_dev', 'db_dev', 'qa_engineer']) {
      expect(byRole.get(code)?.has('docs:review:submit')).toBe(false);
    }
    expect(byRole.get('project_manager')?.has('docs:review:approve')).toBe(true);
    expect(byRole.get('product_manager')?.has('docs:review:approve')).toBe(false);
    for (const code of ['frontend_dev', 'backend_dev', 'db_dev', 'qa_engineer']) {
      expect(byRole.get(code)?.has('docs:review:approve')).toBe(false);
    }
  });
});
