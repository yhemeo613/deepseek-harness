import { Module } from '@nestjs/common';
import { DiffModule } from '../diff/diff.module.js';
import { ExportController } from './export.controller.js';
import { ExportService } from './export.service.js';

/**
 * P3-417：对比结果导出 PDF / 修订版 docx。
 *
 * - 复用 DiffModule 的 CompareService 完成文档、版本与空间权限校验；
 * - ExportService 只做排版，控制器负责审计与 Content-Disposition。
 */
@Module({
  imports: [DiffModule],
  controllers: [ExportController],
  providers: [ExportService],
})
export class ExportModule {}