-- CreateEnum
CREATE TYPE "DocSpaceVisibility" AS ENUM ('INTERNAL', 'PRIVATE');

-- CreateEnum
CREATE TYPE "DocSpaceStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "DocSpaceMemberRole" AS ENUM ('VIEWER', 'EDITOR', 'OWNER');

-- CreateEnum
CREATE TYPE "DocDocumentStatus" AS ENUM ('ACTIVE', 'DELETED');

-- CreateEnum
CREATE TYPE "DocVersionAction" AS ENUM ('CREATE', 'UPDATE', 'RESTORE', 'UPLOAD');

-- CreateEnum
CREATE TYPE "DocActivityAction" AS ENUM ('CREATE', 'UPDATE', 'DELETE', 'RESTORE', 'MOVE', 'RENAME', 'PURGE');

-- CreateEnum
CREATE TYPE "DocArtifactKind" AS ENUM ('TEXT', 'AST', 'THUMBNAIL');

-- CreateTable
CREATE TABLE "doc_blob" (
    "sha" VARCHAR(64) NOT NULL,
    "size" INTEGER NOT NULL,
    "mimeType" VARCHAR(100),
    "refCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doc_blob_pkey" PRIMARY KEY ("sha")
);

-- CreateTable
CREATE TABLE "doc_space" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "visibility" "DocSpaceVisibility" NOT NULL DEFAULT 'INTERNAL',
    "status" "DocSpaceStatus" NOT NULL DEFAULT 'ACTIVE',
    "ownerId" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" VARCHAR(64),

    CONSTRAINT "doc_space_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_space_member" (
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "DocSpaceMemberRole" NOT NULL DEFAULT 'VIEWER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system',

    CONSTRAINT "doc_space_member_pkey" PRIMARY KEY ("spaceId","userId")
);

-- CreateTable
CREATE TABLE "doc_folder" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "parentId" TEXT,
    "name" VARCHAR(255) NOT NULL,
    "path" VARCHAR(1000) NOT NULL,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" VARCHAR(64),

    CONSTRAINT "doc_folder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_document" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "folderId" TEXT,
    "path" VARCHAR(1000) NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "ext" VARCHAR(20) NOT NULL,
    "currentVersionId" TEXT,
    "currentVersionNo" INTEGER NOT NULL DEFAULT 0,
    "size" INTEGER NOT NULL DEFAULT 0,
    "ownerId" VARCHAR(64) NOT NULL,
    "status" "DocDocumentStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" VARCHAR(64),
    "purgeAt" TIMESTAMP(3),

    CONSTRAINT "doc_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_version" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "blobSha" VARCHAR(64) NOT NULL,
    "size" INTEGER NOT NULL,
    "message" VARCHAR(1000) NOT NULL DEFAULT '',
    "authorId" VARCHAR(64),
    "authorName" VARCHAR(100) NOT NULL DEFAULT '',
    "action" "DocVersionAction" NOT NULL DEFAULT 'UPDATE',
    "changeStat" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doc_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_activity" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "documentId" TEXT,
    "actorId" VARCHAR(64),
    "actorName" VARCHAR(100),
    "action" "DocActivityAction" NOT NULL,
    "summary" VARCHAR(500),
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doc_activity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_asset" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "ext" VARCHAR(20) NOT NULL,
    "mimeType" VARCHAR(100) NOT NULL,
    "size" INTEGER NOT NULL,
    "uploadedBy" VARCHAR(64) NOT NULL,
    "refCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doc_asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_artifact" (
    "id" TEXT NOT NULL,
    "blobSha" VARCHAR(64) NOT NULL,
    "kind" "DocArtifactKind" NOT NULL,
    "extractorVersion" VARCHAR(50) NOT NULL,
    "artifactSha" VARCHAR(64),
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doc_artifact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "doc_space_slug_key" ON "doc_space"("slug");

-- CreateIndex
CREATE INDEX "doc_space_ownerId_idx" ON "doc_space"("ownerId");

-- CreateIndex
CREATE INDEX "doc_space_deletedAt_idx" ON "doc_space"("deletedAt");

-- CreateIndex
CREATE INDEX "doc_space_member_userId_idx" ON "doc_space_member"("userId");

-- CreateIndex
CREATE INDEX "doc_folder_spaceId_parentId_idx" ON "doc_folder"("spaceId", "parentId");

-- CreateIndex
CREATE INDEX "doc_folder_deletedAt_idx" ON "doc_folder"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "doc_document_currentVersionId_key" ON "doc_document"("currentVersionId");

-- CreateIndex
CREATE INDEX "doc_document_spaceId_folderId_idx" ON "doc_document"("spaceId", "folderId");

-- CreateIndex
CREATE INDEX "doc_document_deletedAt_idx" ON "doc_document"("deletedAt");

-- CreateIndex
CREATE INDEX "doc_document_purgeAt_idx" ON "doc_document"("purgeAt");

-- CreateIndex
CREATE INDEX "doc_version_blobSha_idx" ON "doc_version"("blobSha");

-- CreateIndex
CREATE INDEX "doc_version_createdAt_idx" ON "doc_version"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "doc_version_documentId_versionNo_key" ON "doc_version"("documentId", "versionNo");

-- CreateIndex
CREATE INDEX "doc_activity_spaceId_createdAt_idx" ON "doc_activity"("spaceId", "createdAt");

-- CreateIndex
CREATE INDEX "doc_activity_documentId_createdAt_idx" ON "doc_activity"("documentId", "createdAt");

-- CreateIndex
CREATE INDEX "doc_activity_actorId_idx" ON "doc_activity"("actorId");

-- CreateIndex
CREATE INDEX "doc_asset_spaceId_idx" ON "doc_asset"("spaceId");

-- CreateIndex
CREATE UNIQUE INDEX "doc_asset_spaceId_sha256_key" ON "doc_asset"("spaceId", "sha256");

-- CreateIndex
CREATE INDEX "doc_artifact_artifactSha_idx" ON "doc_artifact"("artifactSha");

-- CreateIndex
CREATE UNIQUE INDEX "doc_artifact_blobSha_kind_extractorVersion_key" ON "doc_artifact"("blobSha", "kind", "extractorVersion");

-- AddForeignKey
ALTER TABLE "doc_space_member" ADD CONSTRAINT "doc_space_member_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "doc_space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_space_member" ADD CONSTRAINT "doc_space_member_userId_fkey" FOREIGN KEY ("userId") REFERENCES "sys_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_folder" ADD CONSTRAINT "doc_folder_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "doc_space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_folder" ADD CONSTRAINT "doc_folder_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "doc_folder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_document" ADD CONSTRAINT "doc_document_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "doc_space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_document" ADD CONSTRAINT "doc_document_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "doc_folder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_document" ADD CONSTRAINT "doc_document_currentVersionId_fkey" FOREIGN KEY ("currentVersionId") REFERENCES "doc_version"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_version" ADD CONSTRAINT "doc_version_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "doc_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_version" ADD CONSTRAINT "doc_version_blobSha_fkey" FOREIGN KEY ("blobSha") REFERENCES "doc_blob"("sha") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_activity" ADD CONSTRAINT "doc_activity_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "doc_space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_activity" ADD CONSTRAINT "doc_activity_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "doc_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_asset" ADD CONSTRAINT "doc_asset_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "doc_space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_artifact" ADD CONSTRAINT "doc_artifact_blobSha_fkey" FOREIGN KEY ("blobSha") REFERENCES "doc_blob"("sha") ON DELETE CASCADE ON UPDATE CASCADE;

-- 活跃路径唯一：软删除记录不占用唯一键（PG 中 NULL 互不相等，不能放进普通唯一键）
CREATE UNIQUE INDEX "doc_document_spaceId_path_active_key" ON "doc_document"("spaceId", "path") WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX "doc_folder_spaceId_path_active_key" ON "doc_folder"("spaceId", "path") WHERE "deletedAt" IS NULL;

