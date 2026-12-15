-- v2.0：空间去 Git 化 + 内容寻址 blob + 变更流水 + 版本号
CREATE TYPE "DocVersionAction" AS ENUM ('CREATE', 'UPDATE', 'RESTORE', 'UPLOAD');
CREATE TYPE "DocActivityAction" AS ENUM ('CREATE', 'UPDATE', 'DELETE', 'RESTORE', 'MOVE', 'RENAME', 'PURGE');

-- 空间来源允许为空（平台自建存储空间）
ALTER TABLE "doc_space" ALTER COLUMN "sourceId" DROP NOT NULL;
ALTER TABLE "doc_space" DROP CONSTRAINT IF EXISTS "doc_space_sourceId_fkey";
ALTER TABLE "doc_space"
    ADD CONSTRAINT "doc_space_sourceId_fkey"
    FOREIGN KEY ("sourceId") REFERENCES "doc_source"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- 版本号与动作
ALTER TABLE "doc_version" ADD COLUMN "versionNo" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "doc_version" ADD COLUMN "action" "DocVersionAction" NOT NULL DEFAULT 'UPDATE';

-- 按文档回填单调版本号
WITH ranked AS (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY "documentId"
               ORDER BY "committedAt", "createdAt", id
           ) AS rn
    FROM "doc_version"
)
UPDATE "doc_version" v
SET "versionNo" = r.rn
FROM ranked r
WHERE v.id = r.id;

CREATE UNIQUE INDEX "doc_version_documentId_versionNo_key"
    ON "doc_version" ("documentId", "versionNo");

-- 内容寻址 blob
CREATE TABLE "doc_blob" (
    "sha256" VARCHAR(64) NOT NULL,
    "storageKey" VARCHAR(500) NOT NULL,
    "size" INTEGER NOT NULL,
    "mime" VARCHAR(120),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "doc_blob_pkey" PRIMARY KEY ("sha256")
);
CREATE INDEX "doc_blob_createdAt_idx" ON "doc_blob"("createdAt");

-- 变更流水
CREATE TABLE "doc_activity" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "documentId" TEXT,
    "action" "DocActivityAction" NOT NULL,
    "versionId" TEXT,
    "actorId" VARCHAR(64),
    "actorName" VARCHAR(100),
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "doc_activity_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "doc_activity_spaceId_createdAt_idx" ON "doc_activity"("spaceId", "createdAt");
CREATE INDEX "doc_activity_documentId_createdAt_idx" ON "doc_activity"("documentId", "createdAt");
CREATE INDEX "doc_activity_action_idx" ON "doc_activity"("action");