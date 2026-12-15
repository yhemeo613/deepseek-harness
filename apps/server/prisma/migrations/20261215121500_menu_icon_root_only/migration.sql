-- 规则：只有一级菜单允许有图标，子菜单必须为空。
-- 1) 清理历史数据（此前 seed 给页面节点也写了图标）
UPDATE "sys_menu"
SET "icon" = NULL
WHERE "parentId" IS NOT NULL
  AND "icon" IS NOT NULL;

-- 2) 用 CHECK 约束固化，任何写入路径（服务、脚本、手工 SQL）都无法绕过
ALTER TABLE "sys_menu"
  ADD CONSTRAINT "sys_menu_icon_root_only"
  CHECK ("parentId" IS NULL OR "icon" IS NULL);