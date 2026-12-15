import { Module } from '@nestjs/common';
import { CollabModule } from '../collab/collab.module.js';
import { TrashController } from './trash.controller.js';
import { TrashService } from './trash.service.js';

/**
 * P3-408 回收站：软删除列表、恢复、彻底删除、到期清理。
 *
 * PrismaService 由全局 PrismaModule 注入；本模块不引入调度依赖，
 * 到期清理通过 `POST /docs/admin/purge-expired` 触发。
 */
@Module({
  imports: [CollabModule],
  controllers: [TrashController],
  providers: [TrashService],
  exports: [TrashService],
})
export class TrashModule {}