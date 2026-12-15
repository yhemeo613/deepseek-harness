import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@jest/globals';
import bcrypt from 'bcryptjs';
import {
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

  it('展平后含 26 个节点（1 目录 + 5 页面 + 20 按钮/接口）', () => {
    expect(flat).toHaveLength(26);
    expect(flat.filter((n) => n.type === 'DIRECTORY')).toHaveLength(1);
    expect(flat.filter((n) => n.type === 'MENU')).toHaveLength(5);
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