import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module.js';
import { SystemUsersController } from './system-users.controller.js';
import { SystemUsersService } from './system-users.service.js';

@Module({
  imports: [AuthModule],
  controllers: [SystemUsersController],
  providers: [SystemUsersService],
})
export class SystemUsersModule {}