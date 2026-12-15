import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module.js';
import { SearchAdminController, SearchController } from './search.controller.js';
import { SearchService } from './search.service.js';

/** P3-412：全文检索（含历史版本）与索引重放 */
@Module({
  imports: [StorageModule],
  controllers: [SearchController, SearchAdminController],
  providers: [SearchService],
  exports: [SearchService],
})
export class SearchModule {}