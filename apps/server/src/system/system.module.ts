import { Module } from '@nestjs/common';
import { OrgsModule } from './orgs/orgs.module.js';
import { RolesModule } from './roles/roles.module.js';
import { MenusModule } from './menus/menus.module.js';
import { SystemUsersModule } from './users/system-users.module.js';
import { LogsModule } from './logs/logs.module.js';

/**
 * 系统管理模块：组织 / 角色 / 菜单 / 成员 / 审计日志。
 * 各子模块独立注册控制器与服务，统一由本模块挂载到根模块。
 */
@Module({
  imports: [OrgsModule, RolesModule, MenusModule, SystemUsersModule, LogsModule],
})
export class SystemModule {}