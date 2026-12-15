import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { assetObjectName, assetShard } from './asset-path.js';
import type { BlobStore } from './blob-store.js';
import { assertValidSha } from './sha.js';

export { assertValidSha, SHA256_PATTERN } from './sha.js';

/**
 * 本地磁盘实现：`<dataDir>/blobs/<sha 前 2 位>/<sha>`；
 * 富文本图片：`<dataDir>/assets/<sha 前 2 位>/<sha>.<ext>`。
 *
 * - 先写同目录临时文件再 rename，进程中断不会留下半截文件；
 * - 目标已存在时直接返回，重复 put 幂等；
 * - delete 不存在视为成功。
 */
export class LocalBlobStore implements BlobStore {
  constructor(private readonly dataDir: string) {}

  /** contentType 由 S3 实现写入对象元数据；本地实现按内容寻址无需保存。 */
  async put(sha: string, data: Buffer): Promise<void> {
    const target = this.blobPath(sha);
    if (await this.fileExists(target)) {
      return;
    }
    await this.writeAtomic(target, data);
  }

  async get(sha: string): Promise<Buffer> {
    return this.readOrNotFound(this.blobPath(sha), sha);
  }

  async exists(sha: string): Promise<boolean> {
    return this.fileExists(this.blobPath(sha));
  }

  async delete(sha: string): Promise<void> {
    await rm(this.blobPath(sha), { force: true });
  }

  /** 图片写入：key 含扩展名，同一 sha 不同扩展名视为不同对象。 */
  async putAsset(sha: string, ext: string, data: Buffer, contentType: string): Promise<void> {
    // 本地实现不需要 MIME 元数据：图片类型由 doc_asset 记录，读取时回写响应头。
    void contentType;
    const target = this.assetPath(sha, ext);
    if (await this.fileExists(target)) {
      return;
    }
    await this.writeAtomic(target, data);
  }

  async getAsset(sha: string, ext: string): Promise<Buffer> {
    return this.readOrNotFound(this.assetPath(sha, ext), sha);
  }

  private blobPath(sha: string): string {
    assertValidSha(sha);
    return join(this.dataDir, 'blobs', sha.slice(0, 2), sha);
  }

  private assetPath(sha: string, ext: string): string {
    return join(this.dataDir, 'assets', assetShard(sha), assetObjectName(sha, ext));
  }

  /**
   * 同目录临时文件 + rename 原子落盘。
   *
   * 并发写入同一 sha：另一请求已先完成 rename，则视为成功。
   */
  private async writeAtomic(target: string, data: Buffer): Promise<void> {
    await mkdir(dirname(target), { recursive: true });
    const temp = `${target}.tmp-${process.pid}-${randomUUID()}`;
    try {
      await writeFile(temp, data);
      await rename(temp, target);
    } catch (error) {
      await rm(temp, { force: true });
      if (await this.fileExists(target)) {
        return;
      }
      throw error;
    }
  }

  private async readOrNotFound(path: string, sha: string): Promise<Buffer> {
    try {
      return await readFile(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new NotFoundException(`blob 不存在: ${sha}`);
      }
      throw error;
    }
  }

  private async fileExists(path: string): Promise<boolean> {
    try {
      await access(path);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return false;
      }
      throw error;
    }
  }
}