-- 同一版本源下，同一仓库 + 分支 + 根目录只允许一个活跃空间。
-- 旧数据 sourceId 为空，不参与约束。
CREATE UNIQUE INDEX "doc_space_source_repo_branch_root_key"
    ON "doc_space" ("sourceId", "repoId", "defaultBranch", "rootPath")
    WHERE "sourceId" IS NOT NULL AND "deletedAt" IS NULL;