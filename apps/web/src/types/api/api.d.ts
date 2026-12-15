/**
 * API 类型定义（兼容层）
 *
 * 真正的契约定义在 packages/contracts（@harness/contracts），
 * 这里的命名空间只保留模板基础设施仍在引用的形态，字段与后端严格一致。
 */

declare namespace Api {
  /** 通用类型（模板遗留用法） */
  namespace Common {
    interface PaginationParams {
      current: number
      size: number
      total: number
    }

    type CommonSearchParams = Pick<PaginationParams, 'current' | 'size'>

    /** 模板遗留分页结构；新代码请直接用 @harness/contracts 的 PageResult */
    interface PaginatedResponse<T = any> {
      records: T[]
      current: number
      size: number
      total: number
    }

    type EnableStatus = '1' | '2'
  }

  /** 认证类型（对齐后端 /auth/*） */
  namespace Auth {
    interface LoginParams {
      /** 用户名或邮箱 */
      identifier: string
      password: string
    }

    interface LoginResponse {
      accessToken: string
      refreshToken: string
      tokenType: 'Bearer'
      expiresIn: number
    }

    interface UserInfo {
      /** 权限码列表，按钮级控制共用 */
      buttons: string[]
      /** 后端角色码（super_admin / default …） */
      roles: string[]
      /** 权限码列表（system:user:create …） */
      permissions: string[]
      userId: string
      userName: string
      email: string
      avatar?: string
    }
  }

  /** 系统管理类型（对齐后端 /system/*） */
  namespace SystemManage {
    type UserList = import('@harness/contracts').PageResult<
      import('@harness/contracts').SystemUser
    >
    type UserListItem = import('@harness/contracts').SystemUser
    type UserSearchParams = import('@harness/contracts').SystemUserListQuery

    type RoleList = import('@harness/contracts').PageResult<
      import('@harness/contracts').Role
    >
    type RoleListItem = import('@harness/contracts').Role
    type RoleSearchParams = import('@harness/contracts').RoleListQuery

    type OrgNode = import('@harness/contracts').OrgNode
    type PermissionNode = import('@harness/contracts').PermissionNode
  }
}