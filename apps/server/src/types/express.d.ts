// 扩展 Express Request：req.user（认证后写入）与 req.id（pino-http 生成）
import 'express';

declare global {
  namespace Express {
    interface Request {
      user?: import('../auth/auth.types').AuthUser;
      id?: string;
    }
  }
}
