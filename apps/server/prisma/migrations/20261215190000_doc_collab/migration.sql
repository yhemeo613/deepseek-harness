-- CreateEnum
CREATE TYPE "DocSubscriptionTarget" AS ENUM ('SPACE', 'DOCUMENT');

-- DropIndex
DROP INDEX "doc_search_index_content_trgm_idx";

-- DropIndex
DROP INDEX "doc_search_index_title_trgm_idx";

-- CreateTable
CREATE TABLE "doc_comment" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "parentId" TEXT,
    "versionNo" INTEGER,
    "anchor" JSONB,
    "content" TEXT NOT NULL,
    "authorId" VARCHAR(64) NOT NULL,
    "authorName" VARCHAR(100) NOT NULL,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "doc_comment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_subscription" (
    "id" TEXT NOT NULL,
    "userId" VARCHAR(64) NOT NULL,
    "targetType" "DocSubscriptionTarget" NOT NULL,
    "targetId" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doc_subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doc_notification" (
    "id" TEXT NOT NULL,
    "userId" VARCHAR(64) NOT NULL,
    "type" VARCHAR(50) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" VARCHAR(500),
    "documentId" VARCHAR(64),
    "spaceId" VARCHAR(64),
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doc_notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "doc_comment_documentId_createdAt_idx" ON "doc_comment"("documentId", "createdAt");

-- CreateIndex
CREATE INDEX "doc_comment_parentId_idx" ON "doc_comment"("parentId");

-- CreateIndex
CREATE INDEX "doc_subscription_targetType_targetId_idx" ON "doc_subscription"("targetType", "targetId");

-- CreateIndex
CREATE UNIQUE INDEX "doc_subscription_userId_targetType_targetId_key" ON "doc_subscription"("userId", "targetType", "targetId");

-- CreateIndex
CREATE INDEX "doc_notification_userId_readAt_idx" ON "doc_notification"("userId", "readAt");

-- CreateIndex
CREATE INDEX "doc_notification_userId_createdAt_idx" ON "doc_notification"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "doc_comment" ADD CONSTRAINT "doc_comment_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "doc_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_comment" ADD CONSTRAINT "doc_comment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "doc_comment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

