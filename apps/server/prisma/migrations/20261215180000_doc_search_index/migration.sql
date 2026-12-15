-- CreateTable
CREATE TABLE "doc_search_index" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "ext" VARCHAR(20) NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doc_search_index_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "doc_search_index_versionId_key" ON "doc_search_index"("versionId");

-- CreateIndex
CREATE INDEX "doc_search_index_spaceId_idx" ON "doc_search_index"("spaceId");

-- CreateIndex
CREATE INDEX "doc_search_index_documentId_versionNo_idx" ON "doc_search_index"("documentId", "versionNo");

-- AddForeignKey
ALTER TABLE "doc_search_index" ADD CONSTRAINT "doc_search_index_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "doc_space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_search_index" ADD CONSTRAINT "doc_search_index_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "doc_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doc_search_index" ADD CONSTRAINT "doc_search_index_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "doc_version"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 中文/短词子串检索：pg_trgm 让 ILIKE '%关键词%' 可走 GIN 索引
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "doc_search_index_title_trgm_idx" ON "doc_search_index" USING gin ("title" gin_trgm_ops);
CREATE INDEX "doc_search_index_content_trgm_idx" ON "doc_search_index" USING gin ("content" gin_trgm_ops);

