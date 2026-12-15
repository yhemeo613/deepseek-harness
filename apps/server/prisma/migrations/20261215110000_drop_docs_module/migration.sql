-- 回滚文档中枢/版本源业务：删除全部 doc_* 表、枚举与权限节点。
DROP TABLE IF EXISTS
    "doc_activity",
    "doc_blob",
    "doc_artifact",
    "doc_version",
    "doc_document_path",
    "doc_document",
    "doc_sync_job",
    "doc_space_member",
    "doc_space",
    "doc_user_binding",
    "doc_source",
    "doc_credential"
CASCADE;

DROP TYPE IF EXISTS
    "DocVersionAction",
    "DocActivityAction",
    "DocBindingStatus",
    "DocSourceScopeMode",
    "DocMemberRole",
    "DocSyncStatus",
    "DocSyncKind",
    "DocArtifactStatus",
    "DocArtifactKind",
    "DocDocumentStatus",
    "DocVisibility",
    "DocProvider",
    "DocSpaceMode"
CASCADE;

-- 清理文档权限树与角色绑定
DELETE FROM sys_role_menu
WHERE "permissionId" IN (
    SELECT id FROM sys_menu WHERE code = 'docs' OR code LIKE 'docs:%'
);

DELETE FROM sys_menu
WHERE code = 'docs' OR code LIKE 'docs:%';

-- 让权限缓存失效
UPDATE sys_role SET "updatedAt" = now() WHERE code IN (
    'super_admin', 'product_manager', 'project_manager',
    'frontend_dev', 'backend_dev', 'db_dev', 'qa_engineer'
);