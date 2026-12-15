import { Module } from '@nestjs/common';
import { StorageModule } from './storage/storage.module.js';
import { SpacesModule } from './spaces/spaces.module.js';
import { DocumentsModule } from './documents/documents.module.js';
import { ActivityModule } from './activity/activity.module.js';
import { TrashModule } from './trash/trash.module.js';
import { AssetsModule } from './assets/assets.module.js';
import { DiffModule } from './diff/diff.module.js';
import { PermissionsModule } from './permissions/permissions.module.js';
import { SearchModule } from './search/search.module.js';
import { CollabModule } from './collab/collab.module.js';
import { PreviewModule } from './preview/preview.module.js';
import { ReviewModule } from './review/review.module.js';
import { AdminModule } from './admin/admin.module.js';
import { ExportModule } from './export/export.module.js';

/**
 * 文档平台聚合模块。
 *
 * 子模块各自持有控制器与路由前缀（docs/...），本模块只负责装配，
 * 便于 P3-402/403/404 按文件边界并行开发。
 */
@Module({
  imports: [
    StorageModule,
    SpacesModule,
    DocumentsModule,
    ActivityModule,
    TrashModule,
    AssetsModule,
    DiffModule,
    PermissionsModule,
    SearchModule,
    CollabModule,
    PreviewModule,
    ReviewModule,
    AdminModule,
    ExportModule,
  ],
})
export class DocsModule {}