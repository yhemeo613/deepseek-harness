import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { AssetsController } from './assets.controller.js';
import { AssetsService } from './assets.service.js';

/** P3-419 富文本图片上传与受控读取（内容寻址，doc_asset 记录归属）。 */
@Module({
  imports: [StorageModule],
  controllers: [AssetsController],
  providers: [AssetsService],
})
export class AssetsModule {}