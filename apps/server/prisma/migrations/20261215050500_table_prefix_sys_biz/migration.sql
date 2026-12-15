-- 表名模块前缀化：sys_（系统管理） / biz_（业务）
-- 使用 RENAME 保留既有数据；不重建表。
--
-- 说明：
-- 1. 本迁移为幂等版本（按系统目录判断后再改名），可安全重复执行；
-- 2. Prisma 的 @unique 生成的是唯一索引而非唯一约束，因此唯一键用 ALTER INDEX 处理；
-- 3. 主键与外键用 ALTER TABLE RENAME CONSTRAINT 处理。
-- 见 docs/adr/ADR-004-表名模块前缀.md

-- ---------- 1) 表重命名 ----------
DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN SELECT * FROM (VALUES
    ('organizations',    'sys_org'),
    ('users',            'sys_user'),
    ('roles',            'sys_role'),
    ('permissions',      'sys_menu'),
    ('user_roles',       'sys_user_role'),
    ('role_permissions', 'sys_role_menu'),
    ('posts',            'biz_post')
  ) AS m(old_name, new_name)
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_tables
      WHERE schemaname = 'public' AND tablename = t.old_name
    ) THEN
      EXECUTE format('ALTER TABLE %I RENAME TO %I', t.old_name, t.new_name);
    END IF;
  END LOOP;
END $$;

-- ---------- 2) 主键 / 外键重命名 ----------
DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('sys_org',       'organizations_pkey',                   'sys_org_pkey'),
    ('sys_org',       'organizations_parentId_fkey',          'sys_org_parentId_fkey'),
    ('sys_user',      'users_pkey',                           'sys_user_pkey'),
    ('sys_user',      'users_orgId_fkey',                     'sys_user_orgId_fkey'),
    ('sys_role',      'roles_pkey',                           'sys_role_pkey'),
    ('sys_menu',      'permissions_pkey',                     'sys_menu_pkey'),
    ('sys_menu',      'permissions_parentId_fkey',            'sys_menu_parentId_fkey'),
    ('sys_user_role', 'user_roles_pkey',                      'sys_user_role_pkey'),
    ('sys_user_role', 'user_roles_userId_fkey',               'sys_user_role_userId_fkey'),
    ('sys_user_role', 'user_roles_roleId_fkey',               'sys_user_role_roleId_fkey'),
    ('sys_role_menu', 'role_permissions_pkey',                'sys_role_menu_pkey'),
    ('sys_role_menu', 'role_permissions_roleId_fkey',         'sys_role_menu_roleId_fkey'),
    ('sys_role_menu', 'role_permissions_permissionId_fkey',   'sys_role_menu_permissionId_fkey'),
    ('biz_post',      'posts_pkey',                           'biz_post_pkey'),
    ('biz_post',      'posts_authorId_fkey',                  'biz_post_authorId_fkey')
  ) AS m(tbl, old_name, new_name)
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = c.old_name
        AND connamespace = 'public'::regnamespace
    ) THEN
      EXECUTE format('ALTER TABLE %I RENAME CONSTRAINT %I TO %I', c.tbl, c.old_name, c.new_name);
    END IF;
  END LOOP;
END $$;

-- ---------- 3) 唯一索引 / 普通索引重命名 ----------
DO $$
DECLARE
  i RECORD;
BEGIN
  FOR i IN SELECT * FROM (VALUES
    ('organizations_code_key',              'sys_org_code_key'),
    ('organizations_parentId_idx',          'sys_org_parentId_idx'),
    ('users_email_key',                     'sys_user_email_key'),
    ('users_username_key',                  'sys_user_username_key'),
    ('users_orgId_idx',                     'sys_user_orgId_idx'),
    ('roles_code_key',                      'sys_role_code_key'),
    ('permissions_code_key',                'sys_menu_code_key'),
    ('permissions_parentId_idx',            'sys_menu_parentId_idx'),
    ('user_roles_roleId_idx',               'sys_user_role_roleId_idx'),
    ('role_permissions_permissionId_idx',   'sys_role_menu_permissionId_idx'),
    ('posts_authorId_idx',                  'biz_post_authorId_idx')
  ) AS m(old_name, new_name)
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_class
      WHERE relname = i.old_name
        AND relkind = 'i'
        AND relnamespace = 'public'::regnamespace
    ) THEN
      EXECUTE format('ALTER INDEX %I RENAME TO %I', i.old_name, i.new_name);
    END IF;
  END LOOP;
END $$;