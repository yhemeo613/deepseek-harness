import { Module } from '@nestjs/common';
import { MembersController } from './members.controller.js';
import { MembersService } from './members.service.js';

/** P3-409：空间成员管理（docs:admin:*） */
@Module({
  controllers: [MembersController],
  providers: [MembersService],
})
export class PermissionsModule {}