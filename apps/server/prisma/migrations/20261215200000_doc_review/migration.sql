-- CreateEnum
CREATE TYPE "DocReviewStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "doc_review" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "submitterId" VARCHAR(64) NOT NULL,
    "submitterName" VARCHAR(100) NOT NULL,
    "reviewerId" VARCHAR(64),
    "reviewerName" VARCHAR(100),
    "status" "DocReviewStatus" NOT NULL DEFAULT 'SUBMITTED',
    "comment" VARCHAR(1000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "doc_review_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "doc_review_documentId_createdAt_idx" ON "doc_review"("documentId", "createdAt");

-- CreateIndex
CREATE INDEX "doc_review_status_idx" ON "doc_review"("status");

-- AddForeignKey
ALTER TABLE "doc_review" ADD CONSTRAINT "doc_review_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "doc_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_review" ADD CONSTRAINT "doc_review_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "doc_version"("id") ON DELETE CASCADE ON UPDATE CASCADE;