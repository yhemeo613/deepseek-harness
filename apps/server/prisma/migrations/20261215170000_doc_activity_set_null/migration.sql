-- 彻底删除文档后保留 PURGE/历史流水：documentId 置空而不是级联删除
ALTER TABLE "doc_activity" DROP CONSTRAINT "doc_activity_documentId_fkey";
ALTER TABLE "doc_activity" ADD CONSTRAINT "doc_activity_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "doc_document"("id") ON DELETE SET NULL ON UPDATE CASCADE;