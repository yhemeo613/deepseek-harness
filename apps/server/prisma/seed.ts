import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import type { DataScope, PermissionType, PrismaClient } from '../src/generated/prisma/client.js';

/**
 * 内置数据种子。
 *
 * 安全约定：超级管理员初始密码只从环境变量读取，源码中不出现任何口令字面量。
 * 本地 .env 设置 SUPER_ADMIN_INIT_PASSWORD 即可得到 admin 账号；
 * 生产部署必须使用强口令，并首次登录后立即修改。
 */

export const SUPER_ADMIN_USERNAME = 'admin';
export const SUPER_ADMIN_EMAIL = 'admin@example.com';
export const SUPER_ADMIN_PASSWORD_ENV = 'SUPER_ADMIN_INIT_PASSWORD';

/** 读取并校验超级管理员初始密码；缺失或过短直接失败 */
export function readInitPassword(env: NodeJS.ProcessEnv = process.env): string {
  const value = env[SUPER_ADMIN_PASSWORD_ENV];
  if (!value || value.length < 8) {
    throw new Error(
      `缺少环境变量 ${SUPER_ADMIN_PASSWORD_ENV}（至少 8 位）。请在 .env 中设置后重新执行 db:seed。`,
    );
  }
  return value;
}

export interface PermissionSeed {
  type: PermissionType;
  name: string;
  code: string;
  path?: string;
  component?: string;
  icon?: string;
  sort: number;
  children?: PermissionSeed[];
}

/**
 * 内置权限树：目录 → 页面 →（按钮 / 接口）。
 * BUTTON 节点同时用于前端显隐与后端接口校验；只读接口单独声明 API 节点。
 */
export const PERMISSION_TREE: PermissionSeed[] = [
  {
    type: 'DIRECTORY',
    name: '系统管理',
    code: 'system',
    path: '/system',
    icon: 'setting',
    sort: 1,
    children: [
      {
        type: 'MENU',
        name: '用户管理',
        code: 'system:user',
        path: '/system/user',
        component: 'system/user/index',
        sort: 1,
        children: [
          { type: 'BUTTON', name: '新增用户', code: 'system:user:create', sort: 1 },
          { type: 'BUTTON', name: '编辑用户', code: 'system:user:update', sort: 2 },
          { type: 'BUTTON', name: '删除用户', code: 'system:user:delete', sort: 3 },
          { type: 'BUTTON', name: '分配角色', code: 'system:user:assign', sort: 4 },
          { type: 'BUTTON', name: '重置密码', code: 'system:user:reset-password', sort: 5 },
          { type: 'API', name: '查询用户', code: 'system:user:read', sort: 6 },
        ],
      },
      {
        type: 'MENU',
        name: '角色管理',
        code: 'system:role',
        path: '/system/role',
        component: 'system/role/index',
        sort: 2,
        children: [
          { type: 'BUTTON', name: '新增角色', code: 'system:role:create', sort: 1 },
          { type: 'BUTTON', name: '编辑角色', code: 'system:role:update', sort: 2 },
          { type: 'BUTTON', name: '删除角色', code: 'system:role:delete', sort: 3 },
          { type: 'BUTTON', name: '角色授权', code: 'system:role:assign', sort: 4 },
          { type: 'API', name: '查询角色', code: 'system:role:read', sort: 5 },
        ],
      },
      {
        type: 'MENU',
        name: '菜单管理',
        code: 'system:menu',
        path: '/system/menu',
        component: 'system/menu/index',
        sort: 3,
        children: [
          { type: 'BUTTON', name: '新增菜单', code: 'system:menu:create', sort: 1 },
          { type: 'BUTTON', name: '编辑菜单', code: 'system:menu:update', sort: 2 },
          { type: 'BUTTON', name: '删除菜单', code: 'system:menu:delete', sort: 3 },
          { type: 'API', name: '查询菜单', code: 'system:menu:read', sort: 4 },
        ],
      },
      {
        type: 'MENU',
        name: '组织管理',
        code: 'system:org',
        path: '/system/org',
        component: 'system/org/index',
        sort: 4,
        children: [
          { type: 'BUTTON', name: '新增组织', code: 'system:org:create', sort: 1 },
          { type: 'BUTTON', name: '编辑组织', code: 'system:org:update', sort: 2 },
          { type: 'BUTTON', name: '删除组织', code: 'system:org:delete', sort: 3 },
          { type: 'API', name: '查询组织', code: 'system:org:read', sort: 4 },
        ],
      },
      {
        type: 'MENU',
        name: '日志审计',
        code: 'system:log',
        path: '/system/log',
        component: 'system/log/index',
        sort: 5,
        children: [
          { type: 'API', name: '查询日志', code: 'system:log:read', sort: 1 },
        ],
      },
    ],
  },
  {
    type: 'DIRECTORY',
    name: '文档中心',
    code: 'docs',
    path: '/docs',
    icon: 'document',
    sort: 2,
    children: [
      {
        type: 'MENU',
        name: '文档空间',
        code: 'docs:workspace',
        path: '/docs/spaces',
        component: 'docs/spaces/index',
        sort: 1,
        children: [
          { type: 'BUTTON', name: '新建空间', code: 'docs:space:create', sort: 1 },
          { type: 'BUTTON', name: '编辑空间', code: 'docs:space:update', sort: 2 },
          { type: 'BUTTON', name: '删除空间', code: 'docs:space:delete', sort: 3 },
          { type: 'API', name: '查询空间', code: 'docs:space:read', sort: 4 },
          { type: 'BUTTON', name: '新建目录', code: 'docs:folder:create', sort: 5 },
          { type: 'BUTTON', name: '编辑目录', code: 'docs:folder:update', sort: 6 },
          { type: 'BUTTON', name: '删除目录', code: 'docs:folder:delete', sort: 7 },
          { type: 'API', name: '查询目录', code: 'docs:folder:read', sort: 8 },
          { type: 'BUTTON', name: '新建文档', code: 'docs:document:create', sort: 9 },
          { type: 'BUTTON', name: '编辑文档', code: 'docs:document:update', sort: 10 },
          { type: 'BUTTON', name: '删除文档', code: 'docs:document:delete', sort: 11 },
          { type: 'BUTTON', name: '下载文档', code: 'docs:document:download', sort: 12 },
          { type: 'API', name: '查询文档', code: 'docs:document:read', sort: 13 },
          { type: 'API', name: '查询版本', code: 'docs:version:read', sort: 14 },
          { type: 'BUTTON', name: '恢复版本', code: 'docs:version:restore', sort: 15 },
          { type: 'API', name: '版本对比', code: 'docs:compare:read', sort: 16 },
          { type: 'API', name: '查询变更流', code: 'docs:activity:read', sort: 17 },
          { type: 'API', name: '查看回收站', code: 'docs:trash:read', sort: 18 },
          { type: 'BUTTON', name: '恢复文档', code: 'docs:trash:restore', sort: 19 },
          { type: 'BUTTON', name: '清空回收站', code: 'docs:trash:purge', sort: 20 },
          { type: 'API', name: '全文检索', code: 'docs:search:use', sort: 21 },
          { type: 'API', name: '文档管理查看', code: 'docs:admin:read', sort: 22 },
          { type: 'BUTTON', name: '文档管理配置', code: 'docs:admin:update', sort: 23 },
          { type: 'API', name: '查看评论', code: 'docs:comment:read', sort: 24 },
          { type: 'BUTTON', name: '发表评论', code: 'docs:comment:create', sort: 25 },
          { type: 'BUTTON', name: '删除评论', code: 'docs:comment:delete', sort: 26 },
          { type: 'BUTTON', name: '订阅文档', code: 'docs:subscription:manage', sort: 27 },
          { type: 'API', name: '查看通知', code: 'docs:notification:read', sort: 28 },
          { type: 'API', name: '查看评审', code: 'docs:review:read', sort: 29 },
          { type: 'BUTTON', name: '提交评审', code: 'docs:review:submit', sort: 30 },
          { type: 'BUTTON', name: '评审结论', code: 'docs:review:approve', sort: 31 },
        ],
      },
    ],
  },
];

/**
 * 文档平台权限矩阵（PRD §11）。
 *
 * 岗位角色管「功能权限」，空间成员管「数据范围」：
 * - 所有岗位可见文档中心，具备浏览/对比/下载/变更流/回收站只读；
 * - 产品与项目经理可建空间、目录、文档并删除/恢复；
 * - 研发与数据库开发只读；测试额外可上传测试报告（新建/编辑文档）；
 * - 空间删除、审计管理只给项目经理。
 */
const DOCS_READ_PERMS: readonly string[] = [
  'docs:workspace',
  'docs:space:read',
  'docs:folder:read',
  'docs:document:read',
  'docs:document:download',
  'docs:version:read',
  'docs:compare:read',
  'docs:activity:read',
  'docs:trash:read',
  'docs:search:use',
  'docs:review:read',
];

/** 所有岗位都可参与协作：评论、订阅、查看本人通知 */
const DOCS_COLLAB_PERMS: readonly string[] = [
  'docs:comment:read',
  'docs:comment:create',
  'docs:comment:delete',
  'docs:subscription:manage',
  'docs:notification:read',
];

/** 产品 / 项目经理共用的文档写权限（不含空间删除与审计管理） */
const DOCS_EDIT_PERMS: readonly string[] = [
  'docs:space:create',
  'docs:space:update',
  'docs:folder:create',
  'docs:folder:update',
  'docs:folder:delete',
  'docs:document:create',
  'docs:document:update',
  'docs:document:delete',
  'docs:version:restore',
  'docs:trash:restore',
  'docs:trash:purge',
  'docs:review:submit',
];

export interface JobRoleSeed {
  code: string;
  name: string;
  dataScope: DataScope;
  remark: string;
  permissions: string[];
}

/**
 * 公司实际只有六个岗位，系统角色与之一一对应。
 *
 * 职责边界（PRD §2）：
 * - 产品/项目经理：建空间、目录、文档，编辑与删除，恢复版本；
 * - 项目经理额外负责空间删除、成员与审计管理、清空回收站；
 * - 前端/后端/数据库开发：只读、版本对比、评论；
 * - 测试：只读，并可上传测试报告（新建/编辑文档）。
 */
export const JOB_ROLES: JobRoleSeed[] = [
  {
    code: 'product_manager',
    name: '产品经理',
    dataScope: 'ALL',
    remark: '文档主要作者：建目录、写文档、改版、删除与恢复',
    permissions: [...DOCS_READ_PERMS, ...DOCS_EDIT_PERMS, ...DOCS_COLLAB_PERMS],
  },
  {
    code: 'project_manager',
    name: '项目经理',
    dataScope: 'ALL',
    remark: '空间与成员管理、审计、清空回收站',
    permissions: [
      ...DOCS_READ_PERMS,
      ...DOCS_EDIT_PERMS,
      ...DOCS_COLLAB_PERMS,
      'docs:space:delete',
      'docs:admin:read',
      'docs:admin:update',
      'docs:review:approve',
    ],
  },
  {
    code: 'frontend_dev',
    name: '前端开发',
    dataScope: 'ORG_AND_CHILDREN',
    remark: '读产品文档、版本对比、评论',
    permissions: [...DOCS_READ_PERMS, ...DOCS_COLLAB_PERMS],
  },
  {
    code: 'backend_dev',
    name: '后端开发',
    dataScope: 'ORG_AND_CHILDREN',
    remark: '读产品文档、版本对比、评论',
    permissions: [...DOCS_READ_PERMS, ...DOCS_COLLAB_PERMS],
  },
  {
    code: 'db_dev',
    name: '数据库开发',
    dataScope: 'ORG_AND_CHILDREN',
    remark: '读文档、版本对比、评论',
    permissions: [...DOCS_READ_PERMS, ...DOCS_COLLAB_PERMS],
  },
  {
    code: 'qa_engineer',
    name: '测试',
    dataScope: 'ALL',
    remark: '读文档、对比、上传测试报告',
    permissions: [
      ...DOCS_READ_PERMS,
      ...DOCS_COLLAB_PERMS,
      'docs:document:create',
      'docs:document:update',
    ],
  },
];

export interface FlatPermission {
  type: PermissionType;
  name: string;
  code: string;
  path: string | null;
  component: string | null;
  icon: string | null;
  sort: number;
  parentCode: string | null;
}

/** 展平权限树，附带父节点 code 便于逐层落库 */
export function flattenPermissions(
  nodes: PermissionSeed[] = PERMISSION_TREE,
  parentCode: string | null = null,
): FlatPermission[] {
  const result: FlatPermission[] = [];
  for (const node of nodes) {
    result.push({
      type: node.type,
      name: node.name,
      code: node.code,
      path: node.path ?? null,
      component: node.component ?? null,
      icon: node.icon ?? null,
      sort: node.sort,
      parentCode,
    });
    if (node.children?.length) {
      result.push(...flattenPermissions(node.children, node.code));
    }
  }
  return result;
}

/** 生成加盐哈希（种子与测试共用） */
export async function hashSecret(plain: string, rounds: number): Promise<string> {
  return bcrypt.hash(plain, rounds);
}

export interface SeedSummary {
  organizations: number;
  roles: number;
  permissions: number;
  users: number;
}

/**
 * 执行内置数据写入：组织树、内置角色、权限树、内置用户与绑定。
 * 全部按唯一键 upsert，可重复执行。
 */
export async function runSeed(
  prisma: PrismaClient,
  initPassword: string,
  rounds = Number(process.env.BCRYPT_ROUNDS ?? 10),
): Promise<SeedSummary> {
  // ---- 组织树 ----
  const orgTree = [
    { code: 'HQ', name: '天枢科技', parent: null, sort: 1 },
    { code: 'RD', name: '研发中心', parent: 'HQ', sort: 1 },
    { code: 'RD-PLATFORM', name: '平台组', parent: 'RD', sort: 1 },
    { code: 'PRODUCT', name: '产品部', parent: 'HQ', sort: 2 },
  ];
  const orgIds = new Map<string, string>();
  for (const org of orgTree) {
    const parentId = org.parent ? (orgIds.get(org.parent) ?? null) : null;
    const row = await prisma.organization.upsert({
      where: { code: org.code },
      update: { name: org.name, parentId, sort: org.sort, deletedAt: null, deletedBy: null },
      create: { code: org.code, name: org.name, parentId, sort: org.sort },
    });
    orgIds.set(org.code, row.id);
  }

  // ---- 权限树（先父后子）----
  const flat = flattenPermissions();
  const permIds = new Map<string, string>();
  for (const node of flat) {
    const parentId = node.parentCode ? (permIds.get(node.parentCode) ?? null) : null;
    const row = await prisma.permission.upsert({
      where: { code: node.code },
      update: {
        name: node.name,
        type: node.type,
        parentId,
        path: node.path,
        component: node.component,
        icon: node.icon,
        sort: node.sort,
        deletedAt: null,
        deletedBy: null,
      },
      create: {
        name: node.name,
        code: node.code,
        type: node.type,
        parentId,
        path: node.path,
        component: node.component,
        icon: node.icon,
        sort: node.sort,
      },
    });
    permIds.set(node.code, row.id);
  }

  // ---- 内置角色 ----
  const superAdmin = await prisma.role.upsert({
    where: { code: 'super_admin' },
    update: { name: '超级管理员', isBuiltin: true, dataScope: 'ALL', deletedAt: null, deletedBy: null },
    create: {
      code: 'super_admin',
      name: '超级管理员',
      isBuiltin: true,
      dataScope: 'ALL',
      remark: '内置角色，拥有全部权限，不可删除',
    },
  });
  const defaultRole = await prisma.role.upsert({
    where: { code: 'default' },
    update: { name: '普通成员', isBuiltin: true, deletedAt: null, deletedBy: null },
    create: {
      code: 'default',
      name: '普通成员',
      isBuiltin: true,
      dataScope: 'SELF',
      remark: '内置角色，默认无管理权限',
    },
  });

  // ---- 岗位角色（六个实际岗位）----
  const jobRoleIds = new Map<string, string>();
  for (const job of JOB_ROLES) {
    const role = await prisma.role.upsert({
      where: { code: job.code },
      update: {
        name: job.name,
        dataScope: job.dataScope,
        remark: job.remark,
        isBuiltin: true,
        deletedAt: null,
        deletedBy: null,
      },
      create: {
        code: job.code,
        name: job.name,
        dataScope: job.dataScope,
        remark: job.remark,
        isBuiltin: true,
      },
    });
    jobRoleIds.set(job.code, role.id);

    const permissionIds = job.permissions
      .map((code) => permIds.get(code))
      .filter((id): id is string => Boolean(id));

    // 内置岗位授权以代码里的矩阵为准：先清后建，避免历史残留越权
    await prisma.rolePermissionBinding.deleteMany({ where: { roleId: role.id } });
    if (permissionIds.length) {
      await prisma.rolePermissionBinding.createMany({
        data: permissionIds.map((permissionId) => ({ roleId: role.id, permissionId })),
        skipDuplicates: true,
      });
    }
  }

  // 超级管理员绑定全量权限
  for (const permissionId of permIds.values()) {
    await prisma.rolePermissionBinding.upsert({
      where: { roleId_permissionId: { roleId: superAdmin.id, permissionId } },
      update: {},
      create: { roleId: superAdmin.id, permissionId },
    });
  }

  // ---- 内置用户 ----
  const passwordHash = await hashSecret(initPassword, rounds);
  const admin = await prisma.user.upsert({
    where: { email: SUPER_ADMIN_EMAIL },
    update: {
      username: SUPER_ADMIN_USERNAME,
      isBuiltin: true,
      passwordHash,
      orgId: orgIds.get('RD-PLATFORM') ?? null,
      deletedAt: null,
      deletedBy: null,
    },
    create: {
      email: SUPER_ADMIN_EMAIL,
      username: SUPER_ADMIN_USERNAME,
      passwordHash,
      name: '超级管理员',
      role: 'ADMIN',
      isBuiltin: true,
      orgId: orgIds.get('RD-PLATFORM') ?? null,
    },
  });

  const staffPasswordHash = await hashSecret(initPassword, rounds);
  const alice = await prisma.user.upsert({
    where: { email: 'alice@example.com' },
    update: {
      username: 'alice',
      passwordHash: staffPasswordHash,
      orgId: orgIds.get('RD') ?? null,
      deletedAt: null,
      deletedBy: null,
    },
    create: {
      email: 'alice@example.com',
      username: 'alice',
      passwordHash: staffPasswordHash,
      name: 'Alice',
      orgId: orgIds.get('RD') ?? null,
    },
  });
  const bob = await prisma.user.upsert({
    where: { email: 'bob@example.com' },
    update: {
      username: 'bob',
      passwordHash: staffPasswordHash,
      orgId: orgIds.get('PRODUCT') ?? null,
      deletedAt: null,
      deletedBy: null,
    },
    create: {
      email: 'bob@example.com',
      username: 'bob',
      passwordHash: staffPasswordHash,
      name: 'Bob',
      orgId: orgIds.get('PRODUCT') ?? null,
    },
  });

  // ---- 用户-角色绑定 ----
  // 演示账号只保留一个岗位角色：重跑 seed 先清掉历史绑定（如旧的 default）
  await prisma.userRoleBinding.deleteMany({ where: { userId: { in: [alice.id, bob.id] } } });

  const bindings: Array<{ userId: string; roleId: string }> = [
    { userId: admin.id, roleId: superAdmin.id },
    { userId: alice.id, roleId: jobRoleIds.get('backend_dev') ?? defaultRole.id },
    { userId: bob.id, roleId: jobRoleIds.get('product_manager') ?? defaultRole.id },
  ];
  for (const binding of bindings) {
    await prisma.userRoleBinding.upsert({
      where: { userId_roleId: binding },
      update: {},
      create: binding,
    });
  }

  // ---- 演示文章 ----
  const postsCount = await prisma.post.count();
  if (postsCount === 0) {
    await prisma.post.createMany({
      data: [
        {
          title: 'Nest 12 + Prisma 7 架构底座发布',
          content: 'driver-adapter 模式、zod 校验、双令牌认证一应俱全。',
          published: true,
          authorId: admin.id,
        },
        {
          title: 'RBAC 权限体系上线',
          content: '组织、角色、菜单、按钮、接口四级权限控制。',
          published: true,
          authorId: admin.id,
        },
      ],
    });
  }

  return {
    organizations: orgIds.size,
    roles: 2 + JOB_ROLES.length,
    permissions: permIds.size,
    users: 3,
  };
}

/**
 * 权限树/授权变更后失效权限缓存（perm:ver +1）。
 * Redis 不可用时只告警：旧键会在 TTL（1h）后自然过期。
 */
async function bumpPermissionVersion(): Promise<void> {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) return;

  const { Redis } = await import('ioredis');
  const client = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
  try {
    await client.connect();
    await client.incr('perm:ver');
    console.log('   ↻ 已失效权限缓存（perm:ver +1）');
  } catch (error) {
    console.warn(
      '   ⚠ 权限缓存失效失败（旧缓存将在 TTL 后过期）:',
      (error as Error).message,
    );
  } finally {
    client.disconnect();
  }
}

async function main(): Promise<void> {
  const { PrismaClient } = await import('../src/generated/prisma/client.js');
  const { PrismaPg } = await import('@prisma/adapter-pg');

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  try {
    const summary = await runSeed(prisma, readInitPassword());
    await bumpPermissionVersion();
    console.log(
      `✅ Seed 完成：组织 ${summary.organizations} · 角色 ${summary.roles} · 权限 ${summary.permissions} · 用户 ${summary.users}`,
    );
    console.log(`   超级管理员：${SUPER_ADMIN_USERNAME} / ${SUPER_ADMIN_PASSWORD_ENV}（见 .env）`);
  } finally {
    await prisma.$disconnect();
  }
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  main().catch((error: unknown) => {
    console.error('❌ Seed 失败:', error);
    process.exitCode = 1;
  });
}