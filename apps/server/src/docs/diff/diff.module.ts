import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { CompareController } from './compare.controller.js';
import { CompareService } from './compare.service.js';

/**
 * P3-406：版本对比与 Block 提取。
 *
 * - `extractors/` 负责 HTML / Markdown / docx / pdf → 同构 Block
 * - `diff.ts` 为 LCS + 相似度配对的纯函数
 * - 解析结果按 (blobSha, AST, extractorVersion) 缓存到 DocArtifact
 */
@Module({
  imports: [StorageModule],
  controllers: [CompareController],
  providers: [CompareService],
  exports: [CompareService],
})
export class DiffModule {}