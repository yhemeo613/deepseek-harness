import { Module } from '@nestjs/common';
import { SpacesController } from './spaces.controller.js';
import { SpacesService } from './spaces.service.js';
import {
  FoldersController,
  SpaceFoldersController,
  SpaceTreeController,
} from './folders.controller.js';
import { FoldersService } from './folders.service.js';

/**
 * P3-403：空间与目录树。
 *
 * 路由前缀由全局 /api/v1 提供：
 * - /docs/spaces：空间 CRUD
 * - /docs/spaces/:id/folders：目录列表 / 新建
 * - /docs/spaces/:id/tree：当前层目录 + 文档摘要
 * - /docs/folders/:id：目录重命名/移动/删除
 *
 * P3-409 再统一接入 docs:* 权限码；本模块当前只依赖空间可见性与成员角色。
 */
@Module({
  controllers: [
    SpacesController,
    SpaceFoldersController,
    SpaceTreeController,
    FoldersController,
  ],
  providers: [SpacesService, FoldersService],
})
export class SpacesModule {}