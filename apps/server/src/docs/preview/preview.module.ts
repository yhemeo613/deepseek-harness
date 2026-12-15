import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { PreviewController } from './preview.controller.js';
import { PreviewService } from './preview.service.js';

/**
 * P3-414：xlsx/pptx 结构化预览。
 *
 * `GET /docs/documents/:id/preview?versionId=` 读取版本 blob 后按扩展名
 * 返回 sheets / slides / blocks，解析失败以 degraded=true 兜底。
 */
@Module({
  imports: [StorageModule],
  controllers: [PreviewController],
  providers: [PreviewService],
})
export class PreviewModule {}