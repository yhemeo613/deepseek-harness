import { z } from 'zod';

/** 注册：邮箱 + 强密码（≥8 位）+ 可选昵称 */
export const registerSchema = z.object({
  email: z.email('邮箱格式不正确').max(255),
  password: z
    .string()
    .min(8, '密码至少 8 位')
    .max(72, '密码最多 72 位')
    .regex(/[A-Za-z]/, '密码需包含字母')
    .regex(/[0-9]/, '密码需包含数字'),
  name: z.string().min(1).max(50).optional(),
});
export type RegisterDto = z.infer<typeof registerSchema>;

/** 登录：identifier 同时接受用户名或邮箱 */
export const loginSchema = z.object({
  identifier: z.string().min(3, '请输入用户名或邮箱').max(255),
  password: z.string().min(1, '密码不能为空'),
});
export type LoginDto = z.infer<typeof loginSchema>;

/** 刷新令牌 */
export const refreshSchema = z.object({
  refreshToken: z.string().min(10, '刷新令牌格式不正确'),
});
export type RefreshDto = z.infer<typeof refreshSchema>;

/** 登出：refreshToken 可选（尽量带上以便吊销） */
export const logoutSchema = z.object({
  refreshToken: z.string().min(10).optional(),
});
export type LogoutDto = z.infer<typeof logoutSchema>;
