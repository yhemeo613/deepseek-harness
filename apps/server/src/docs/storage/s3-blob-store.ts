import { NotFoundException } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { assetKey } from './asset-path.js';
import type { BlobStore } from './blob-store.js';
import { assertValidSha } from './sha.js';

export interface S3BlobStoreConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** MinIO 必须 true；云厂商 OSS/COS 视兼容模式。 */
  forcePathStyle: boolean;
}

/** 对象键布局：`blobs/<sha 前 2 位>/<sha>`，与 PRD 8.3 一致。 */
export function blobKey(sha: string): string {
  assertValidSha(sha);
  return `blobs/${sha.slice(0, 2)}/${sha}`;
}

function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return (
    err.name === 'NoSuchKey' ||
    err.name === 'NotFound' ||
    err.$metadata?.httpStatusCode === 404
  );
}

/**
 * S3 兼容对象存储实现（MinIO / 阿里云 OSS / 腾讯云 COS）。
 *
 * - 桶保持私有，不生成预签名 URL；
 * - 相同 sha 落在同一 key，put 前先 HeadObject 跳过重复上传；
 * - 图片独立前缀 `assets/<前2位>/<sha>.<ext>`，避免与正文哈希冲突；
 * - delete 遵循 S3 幂等语义，对象不存在不报错。
 */
export class S3BlobStore implements BlobStore {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: S3BlobStoreConfig, client?: S3Client) {
    this.bucket = config.bucket;
    this.client =
      client ??
      new S3Client({
        endpoint: config.endpoint,
        region: config.region,
        forcePathStyle: config.forcePathStyle,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
      });
  }

  async put(sha: string, data: Buffer, contentType?: string): Promise<void> {
    const key = blobKey(sha);
    if (await this.objectExists(key)) {
      return;
    }
    await this.putObject(key, data, contentType);
  }

  async get(sha: string): Promise<Buffer> {
    return this.getObject(blobKey(sha), sha);
  }

  async exists(sha: string): Promise<boolean> {
    return this.objectExists(blobKey(sha));
  }

  async delete(sha: string): Promise<void> {
    const key = blobKey(sha);
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async putAsset(sha: string, ext: string, data: Buffer, contentType: string): Promise<void> {
    const key = assetKey(sha, ext);
    if (await this.objectExists(key)) {
      return;
    }
    await this.putObject(key, data, contentType);
  }

  async getAsset(sha: string, ext: string): Promise<Buffer> {
    return this.getObject(assetKey(sha, ext), sha);
  }

  private async putObject(key: string, data: Buffer, contentType?: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        ContentType: contentType,
      }),
    );
  }

  private async getObject(key: string, sha: string): Promise<Buffer> {
    try {
      const output = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      if (!output.Body) {
        throw new NotFoundException(`blob 不存在: ${sha}`);
      }
      return Buffer.from(await output.Body.transformToByteArray());
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      if (isNotFoundError(error)) {
        throw new NotFoundException(`blob 不存在: ${sha}`);
      }
      throw error;
    }
  }

  private async objectExists(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch (error) {
      if (isNotFoundError(error)) {
        return false;
      }
      throw error;
    }
  }
}