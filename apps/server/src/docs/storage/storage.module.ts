import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.schema.js';
import { BLOB_STORE, type BlobStore } from './blob-store.js';
import { LocalBlobStore } from './local-blob-store.js';
import { S3BlobStore } from './s3-blob-store.js';

/**
 * BlobStore 装配：按 `DOCS_STORAGE_DRIVER` 选择本地磁盘或 S3 兼容存储。
 *
 * `driver=s3` 时在工厂内校验必需配置并 fail-fast；错误信息只列出缺失的
 * 变量名，不回显任何密钥值。
 */
@Module({
  providers: [
    {
      provide: BLOB_STORE,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): BlobStore => {
        const driver = config.get('DOCS_STORAGE_DRIVER', { infer: true });

        if (driver === 's3') {
          const endpoint = config.get('S3_ENDPOINT', { infer: true });
          const bucket = config.get('S3_BUCKET', { infer: true });
          const accessKeyId = config.get('S3_ACCESS_KEY', { infer: true });
          const secretAccessKey = config.get('S3_SECRET_KEY', { infer: true });

          if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
            const missing = [
              !endpoint && 'S3_ENDPOINT',
              !bucket && 'S3_BUCKET',
              !accessKeyId && 'S3_ACCESS_KEY',
              !secretAccessKey && 'S3_SECRET_KEY',
            ].filter((name): name is string => Boolean(name));
            throw new Error(
              `DOCS_STORAGE_DRIVER=s3 缺少必填环境变量：${missing.join(', ')}`,
            );
          }

          return new S3BlobStore({
            endpoint,
            bucket,
            accessKeyId,
            secretAccessKey,
            region: config.get('S3_REGION', { infer: true }),
            forcePathStyle: config.get('S3_FORCE_PATH_STYLE', { infer: true }),
          });
        }

        return new LocalBlobStore(config.get('DOCS_DATA_DIR', { infer: true }));
      },
    },
  ],
  exports: [BLOB_STORE],
})
export class StorageModule {}