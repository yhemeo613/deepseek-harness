import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { PermCacheService } from '../common/utils/perm-cache.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

/**
 * 认证模块：
 * - JwtModule 不设全局密钥——双令牌使用不同密钥，签发/校验时逐次显式传入
 * - APP_GUARD 全局注册认证与 RBAC 守卫（@Public() 显式豁免）
 * - PermCacheService 同时供系统管理模块做权限失效
 */
@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [
    AuthService,
    PermCacheService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [PermCacheService],
})
export class AuthModule {}
