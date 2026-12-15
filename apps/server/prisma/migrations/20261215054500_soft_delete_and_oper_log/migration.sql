-- AlterTable
ALTER TABLE "biz_post" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" VARCHAR(64);

-- AlterTable
ALTER TABLE "sys_menu" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" VARCHAR(64);

-- AlterTable
ALTER TABLE "sys_org" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" VARCHAR(64);

-- AlterTable
ALTER TABLE "sys_role" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" VARCHAR(64);

-- AlterTable
ALTER TABLE "sys_user" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" VARCHAR(64);

-- CreateTable
CREATE TABLE "log_oper" (
    "id" TEXT NOT NULL,
    "module" VARCHAR(50) NOT NULL,
    "action" VARCHAR(50) NOT NULL,
    "targetType" VARCHAR(50),
    "targetId" VARCHAR(64),
    "description" VARCHAR(200),
    "requestMethod" VARCHAR(10) NOT NULL,
    "requestUrl" VARCHAR(300) NOT NULL,
    "requestId" VARCHAR(64),
    "actorId" VARCHAR(64),
    "actorName" VARCHAR(100),
    "ip" VARCHAR(64),
    "userAgent" VARCHAR(300),
    "body" JSONB,
    "before" JSONB,
    "after" JSONB,
    "success" BOOLEAN NOT NULL DEFAULT true,
    "errorMessage" VARCHAR(500),
    "durationMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "log_oper_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "log_oper_actorId_idx" ON "log_oper"("actorId");

-- CreateIndex
CREATE INDEX "log_oper_module_action_idx" ON "log_oper"("module", "action");

-- CreateIndex
CREATE INDEX "log_oper_targetType_targetId_idx" ON "log_oper"("targetType", "targetId");

-- CreateIndex
CREATE INDEX "log_oper_createdAt_idx" ON "log_oper"("createdAt");

-- CreateIndex
CREATE INDEX "biz_post_deletedAt_idx" ON "biz_post"("deletedAt");

-- CreateIndex
CREATE INDEX "sys_menu_deletedAt_idx" ON "sys_menu"("deletedAt");

-- CreateIndex
CREATE INDEX "sys_org_deletedAt_idx" ON "sys_org"("deletedAt");

-- CreateIndex
CREATE INDEX "sys_role_deletedAt_idx" ON "sys_role"("deletedAt");

-- CreateIndex
CREATE INDEX "sys_user_deletedAt_idx" ON "sys_user"("deletedAt");

