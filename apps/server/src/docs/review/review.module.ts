import { Module } from '@nestjs/common';
import { ReviewController } from './review.controller.js';
import { ReviewService } from './review.service.js';

/** P3-416：评审流（提交 → 评审 → 发布） */
@Module({
  controllers: [ReviewController],
  providers: [ReviewService],
})
export class ReviewModule {}