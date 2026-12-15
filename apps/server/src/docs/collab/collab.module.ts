import { Module } from '@nestjs/common';
import {
  DocCommentController,
  DocCommentsController,
  DocNotificationsController,
  DocSubscriptionsController,
} from './collab.controller.js';
import { CollabService } from './collab.service.js';

/** P3-413：评论、订阅与站内通知 */
@Module({
  controllers: [
    DocCommentsController,
    DocCommentController,
    DocSubscriptionsController,
    DocNotificationsController,
  ],
  providers: [CollabService],
  exports: [CollabService],
})
export class CollabModule {}