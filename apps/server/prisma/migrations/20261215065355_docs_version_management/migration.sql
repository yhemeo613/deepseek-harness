-- CreateEnum
CREATE TYPE "DocSpaceMode" AS ENUM ('ACCESS', 'HOSTED');

-- CreateEnum
CREATE TYPE "DocProvider" AS ENUM ('GITHUB', 'GITLAB', 'GITEE', 'GIT', 'GENERIC_SVN');

-- CreateEnum
CREATE TYPE "DocVisibility" AS ENUM ('PUBLIC', 'INTERNAL');

-- CreateEnum
CREATE TYPE "DocDocumentStatus" AS ENUM ('ACTIVE', 'DELETED');

-- CreateEnum
CREATE TYPE "DocArtifactKind" AS ENUM ('TEXT', 'AST', 'HTML', 'PDF', 'THUMB');

-- CreateEnum
CREATE TYPE "DocArtifactStatus" AS ENUM ('QUEUED', 'PROCESSING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "DocSyncKind" AS ENUM ('INITIAL', 'WEBHOOK', 'MANUAL', 'SCHEDULED');

-- CreateEnum
CREATE TYPE "DocSyncStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCESS', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "DocMemberRole" AS ENUM ('VIEWER', 'EDITOR', 'OWNER');

-- CreateTable
CREATE TABLE "doc_space" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "mode" "DocSpaceMode" NOT NULL DEFAULT 'ACCESS',
    "provider" "DocProvider" NOT NULL,
    "credentialId" TEXT,
    "remoteUrl" VARCHAR(500),
    "defaultBranch" VARCHAR(120) NOT NULL DEFAULT 'main',
    "rootPath" VARCHAR(500) NOT NULL DEFAULT '',
    "visibility" "DocVisibility" NOT NULL DEFAULT 'INTERNAL',
    "ownerId" VARCHAR(64) NOT NULL,
    "status" "EntityStatus" NOT NULL DEFAULT 'ENABLED',
    "headCommit" VARCHAR(64),
    "lastSyncedAt" TIMESTAMP(3),
    "syncError" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" VARCHAR(64),

    CONSTRAINT "doc_space_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_credential" (
    "id" TEXT NOT NULL,
    "provider" "DocProvider" NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "encryptedToken" TEXT NOT NULL,
    "meta" JSONB,
    "lastVerifiedAt" TIMESTAMP(3),
    "status" "EntityStatus" NOT NULL DEFAULT 'ENABLED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" VARCHAR(64),

    CONSTRAINT "doc_credential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_document" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "path" VARCHAR(1000) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "ext" VARCHAR(20) NOT NULL,
    "size" INTEGER NOT NULL DEFAULT 0,
    "headBlobSha" VARCHAR(64) NOT NULL,
    "headVersionId" VARCHAR(64),
    "lastCommitSha" VARCHAR(64),
    "lastAuthorName" VARCHAR(100),
    "lastCommittedAt" TIMESTAMP(3),
    "ownerId" VARCHAR(64),
    "status" "DocDocumentStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" VARCHAR(64),

    CONSTRAINT "doc_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_document_path" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "path" VARCHAR(1000) NOT NULL,
    "commitSha" VARCHAR(64) NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validTo" TIMESTAMP(3),

    CONSTRAINT "doc_document_path_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_version" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "ref" VARCHAR(200) NOT NULL,
    "commitSha" VARCHAR(64) NOT NULL,
    "blobSha" VARCHAR(64) NOT NULL,
    "parentCommitSha" VARCHAR(64),
    "message" VARCHAR(1000) NOT NULL,
    "authorName" VARCHAR(100) NOT NULL,
    "authorEmail" VARCHAR(200),
    "authorId" VARCHAR(64),
    "committedAt" TIMESTAMP(3) NOT NULL,
    "isMerge" BOOLEAN NOT NULL DEFAULT false,
    "size" INTEGER NOT NULL DEFAULT 0,
    "changeStat" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doc_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_sync_job" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "kind" "DocSyncKind" NOT NULL,
    "status" "DocSyncStatus" NOT NULL DEFAULT 'PENDING',
    "cursorBefore" VARCHAR(64),
    "cursorAfter" VARCHAR(64),
    "stats" JSONB,
    "error" VARCHAR(1000),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "operatorId" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system',

    CONSTRAINT "doc_sync_job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_space_member" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" VARCHAR(64) NOT NULL,
    "role" "DocMemberRole" NOT NULL DEFAULT 'VIEWER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system',
    "deletedAt" TIMESTAMP(3),
    "deletedBy" VARCHAR(64),

    CONSTRAINT "doc_space_member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_artifact" (
    "id" TEXT NOT NULL,
    "blobSha" VARCHAR(64) NOT NULL,
    "ext" VARCHAR(20) NOT NULL,
    "kind" "DocArtifactKind" NOT NULL,
    "objectKey" VARCHAR(500) NOT NULL,
    "size" INTEGER NOT NULL DEFAULT 0,
    "extractorVersion" VARCHAR(20) NOT NULL,
    "status" "DocArtifactStatus" NOT NULL DEFAULT 'QUEUED',
    "error" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "doc_artifact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "doc_space_slug_key" ON "doc_space"("slug");

-- CreateIndex
CREATE INDEX "doc_space_provider_idx" ON "doc_space"("provider");

-- CreateIndex
CREATE INDEX "doc_space_deletedAt_idx" ON "doc_space"("deletedAt");

-- CreateIndex
CREATE INDEX "doc_space_ownerId_idx" ON "doc_space"("ownerId");

-- CreateIndex
CREATE INDEX "doc_credential_provider_idx" ON "doc_credential"("provider");

-- CreateIndex
CREATE INDEX "doc_credential_deletedAt_idx" ON "doc_credential"("deletedAt");

-- CreateIndex
CREATE INDEX "doc_document_spaceId_path_idx" ON "doc_document"("spaceId", "path");

-- CreateIndex
CREATE INDEX "doc_document_spaceId_deletedAt_idx" ON "doc_document"("spaceId", "deletedAt");

-- CreateIndex
CREATE INDEX "doc_document_spaceId_lastCommittedAt_idx" ON "doc_document"("spaceId", "lastCommittedAt");

-- CreateIndex
CREATE INDEX "doc_document_path_documentId_validTo_idx" ON "doc_document_path"("documentId", "validTo");

-- CreateIndex
CREATE INDEX "doc_version_documentId_committedAt_idx" ON "doc_version"("documentId", "committedAt");

-- CreateIndex
CREATE UNIQUE INDEX "doc_version_documentId_commitSha_ref_key" ON "doc_version"("documentId", "commitSha", "ref");

-- CreateIndex
CREATE INDEX "doc_sync_job_spaceId_createdAt_idx" ON "doc_sync_job"("spaceId", "createdAt");

-- CreateIndex
CREATE INDEX "doc_sync_job_status_idx" ON "doc_sync_job"("status");

-- CreateIndex
CREATE INDEX "doc_space_member_userId_idx" ON "doc_space_member"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "doc_space_member_spaceId_userId_key" ON "doc_space_member"("spaceId", "userId");

-- CreateIndex
CREATE INDEX "doc_artifact_status_idx" ON "doc_artifact"("status");

-- CreateIndex
CREATE UNIQUE INDEX "doc_artifact_blobSha_kind_extractorVersion_key" ON "doc_artifact"("blobSha", "kind", "extractorVersion");

-- AddForeignKey
ALTER TABLE "doc_space" ADD CONSTRAINT "doc_space_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "doc_credential"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_document" ADD CONSTRAINT "doc_document_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "doc_space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_document_path" ADD CONSTRAINT "doc_document_path_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "doc_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_version" ADD CONSTRAINT "doc_version_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "doc_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_sync_job" ADD CONSTRAINT "doc_sync_job_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "doc_space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_space_member" ADD CONSTRAINT "doc_space_member_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "doc_space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 活跃文档路径唯一：软删除后可复用同一路径。
-- 不能用 @@unique([spaceId, path, deletedAt])：PostgreSQL 中 NULL 互不相等，会导致重复活跃记录。
CREATE UNIQUE INDEX "doc_document_spaceId_path_active_key"
    ON "doc_document" ("spaceId", "path")
    WHERE "deletedAt" IS NULL;
