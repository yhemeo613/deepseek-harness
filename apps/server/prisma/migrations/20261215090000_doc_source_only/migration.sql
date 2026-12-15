-- 统一到「版本源」模型：所有空间必须来自版本源，删除遗留的空间级凭证。
-- 迁移策略：把旧空间的加密凭证密文原样搬到一个迁移版本源，再回填空间的 source/repo 字段。

-- 1) 为每个仍有空间的 provider 建一个迁移版本源
CREATE TEMP TABLE _mig_source AS
SELECT DISTINCT ON (s.provider)
    'legacy-' || substr(md5(s.provider::text), 1, 20) AS id,
    s.provider,
    c."encryptedToken"
FROM doc_space s
JOIN doc_credential c ON c.id = s."credentialId"
WHERE s."sourceId" IS NULL;

INSERT INTO doc_source (
    id, name, provider, "baseUrl", "encryptedSystemToken", meta,
    "repoScopeMode", "repoAllowlist", "lastVerifiedAt", status,
    "createdAt", "createdBy", "updatedAt"
)
SELECT
    id,
    '迁移版本源 - ' || provider::text,
    provider,
    NULL,
    "encryptedToken",
    NULL,
    'ALL',
    NULL,
    now(),
    'ENABLED',
    now(),
    'migration',
    now()
FROM _mig_source;

-- 2) 回填空间的来源与仓库标识（从 remoteUrl 解析 owner/repo）
UPDATE doc_space s
SET
    "sourceId" = m.id,
    "repoFullName" = regexp_replace(regexp_replace(s."remoteUrl", '^.*/', ''), '\.git$', ''),
    "repoId" = regexp_replace(regexp_replace(s."remoteUrl", '^.*/', ''), '\.git$', '')
FROM _mig_source m
WHERE s."sourceId" IS NULL
  AND s.provider = m.provider
  AND s."remoteUrl" IS NOT NULL;

DROP TABLE _mig_source;

-- 3) source/repo 改为必填，外键改为 RESTRICT
ALTER TABLE doc_space ALTER COLUMN "sourceId" SET NOT NULL;
ALTER TABLE doc_space ALTER COLUMN "repoId" SET NOT NULL;
ALTER TABLE doc_space ALTER COLUMN "repoFullName" SET NOT NULL;

ALTER TABLE doc_space DROP CONSTRAINT IF EXISTS "doc_space_sourceId_fkey";
ALTER TABLE doc_space
    ADD CONSTRAINT "doc_space_sourceId_fkey"
    FOREIGN KEY ("sourceId") REFERENCES doc_source(id)
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- 4) 删除遗留列与空间级凭证表
ALTER TABLE doc_space DROP CONSTRAINT IF EXISTS "doc_space_credentialId_fkey";
ALTER TABLE doc_space DROP COLUMN IF EXISTS "credentialId";
ALTER TABLE doc_space DROP COLUMN IF EXISTS "remoteUrl";
DROP TABLE IF EXISTS doc_credential;