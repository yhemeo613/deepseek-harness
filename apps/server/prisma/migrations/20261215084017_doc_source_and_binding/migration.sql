-- CreateEnum
CREATE TYPE "DocSourceScopeMode" AS ENUM ('ALL', 'ALLOWLIST');

-- CreateEnum
CREATE TYPE "DocBindingStatus" AS ENUM ('ACTIVE', 'INVALID', 'REVOKED');

-- AlterTable
ALTER TABLE "doc_space" ADD COLUMN     "repoFullName" VARCHAR(300),
ADD COLUMN     "repoId" VARCHAR(300),
ADD COLUMN     "sourceId" TEXT;

-- CreateTable
CREATE TABLE "doc_source" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "provider" "DocProvider" NOT NULL,
    "baseUrl" VARCHAR(300),
    "encryptedSystemToken" TEXT NOT NULL,
    "meta" JSONB,
    "repoScopeMode" "DocSourceScopeMode" NOT NULL DEFAULT 'ALLOWLIST',
    "repoAllowlist" JSONB,
    "lastVerifiedAt" TIMESTAMP(3),
    "status" "EntityStatus" NOT NULL DEFAULT 'ENABLED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" VARCHAR(64),

    CONSTRAINT "doc_source_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_user_binding" (
    "id" TEXT NOT NULL,
    "userId" VARCHAR(64) NOT NULL,
    "sourceId" TEXT NOT NULL,
    "provider" "DocProvider" NOT NULL,
    "externalAccount" VARCHAR(100) NOT NULL,
    "encryptedToken" TEXT NOT NULL,
    "scopes" VARCHAR(300),
    "lastVerifiedAt" TIMESTAMP(3),
    "status" "DocBindingStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "doc_user_binding_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "doc_source_provider_idx" ON "doc_source"("provider");

-- CreateIndex
CREATE INDEX "doc_source_deletedAt_idx" ON "doc_source"("deletedAt");

-- CreateIndex
CREATE INDEX "doc_user_binding_sourceId_idx" ON "doc_user_binding"("sourceId");

-- CreateIndex
CREATE INDEX "doc_user_binding_status_idx" ON "doc_user_binding"("status");

-- CreateIndex
CREATE UNIQUE INDEX "doc_user_binding_userId_sourceId_key" ON "doc_user_binding"("userId", "sourceId");

-- CreateIndex
CREATE INDEX "doc_space_sourceId_idx" ON "doc_space"("sourceId");

-- AddForeignKey
ALTER TABLE "doc_space" ADD CONSTRAINT "doc_space_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "doc_source"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_user_binding" ADD CONSTRAINT "doc_user_binding_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "doc_source"("id") ON DELETE CASCADE ON UPDATE CASCADE;
