import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { CollabModule } from '../collab/collab.module.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsService } from './documents.service.js';

/** P3-404：文档 CRUD、保存即版本、乐观锁与下载 */
@Module({
  imports: [StorageModule, CollabModule],
  controllers: [DocumentsController],
  providers: [DocumentsService],
})
export class DocumentsModule {}