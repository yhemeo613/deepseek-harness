-- AlterTable
ALTER TABLE "biz_post" ADD COLUMN     "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system';

-- AlterTable
ALTER TABLE "sys_menu" ADD COLUMN     "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system';

-- AlterTable
ALTER TABLE "sys_org" ADD COLUMN     "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system';

-- AlterTable
ALTER TABLE "sys_role" ADD COLUMN     "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system';

-- AlterTable
ALTER TABLE "sys_role_menu" ADD COLUMN     "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system',
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" VARCHAR(64);

-- AlterTable
ALTER TABLE "sys_user" ADD COLUMN     "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system';

-- AlterTable
ALTER TABLE "sys_user_role" ADD COLUMN     "createdBy" VARCHAR(64) NOT NULL DEFAULT 'system',
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" VARCHAR(64);

