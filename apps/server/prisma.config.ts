import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Prisma 7 通过该文件接管 CLI 配置（不再读取 package.json#prisma，也不会自动加载 .env，
// 因此首行显式引入 dotenv）。datasource.url 仅供 migrate / db push / studio 使用；
// `prisma generate` 不需要连接串，CI / Docker 构建阶段无真实连接串时使用占位符兜底。
export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url:
      process.env.DATABASE_URL ??
      'postgresql://postgres:postgres@localhost:5432/placeholder?schema=public',
  },
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
});