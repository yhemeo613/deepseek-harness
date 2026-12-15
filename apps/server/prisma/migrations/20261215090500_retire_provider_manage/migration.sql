-- 旧权限码 docs:provider:manage 由 docs:source:manage + docs:binding:self 取代。
-- 先清理角色绑定，再软删除节点，避免菜单管理里出现两个“凭证/版本源”入口。
DELETE FROM sys_role_menu
WHERE "permissionId" IN (SELECT id FROM sys_menu WHERE code = 'docs:provider:manage');

UPDATE sys_menu
SET "deletedAt" = now(), "deletedBy" = 'migration'
WHERE code = 'docs:provider:manage'
  AND "deletedAt" IS NULL;