import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';

/**
 * P3-418：管理端统计/任务/开关。
 *
 * Prisma / Redis 由全局模块注入；到期清理与索引重放复用 Trash / Search 模块。
 */
@Module({
  controllers: [AdminController],
  providers: [AdminService],
  exports: [AdminService],
})
export class AdminModule {}