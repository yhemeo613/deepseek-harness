import { BadRequestException } from '@nestjs/common';
import { assertValidSha } from './local-blob-store.js';

/** 富文本图片允许的扩展名（统一小写）；jpeg 与 jpg 等价保留。 */
export const ASSET_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'gif'] as const;

export type AssetExt = (typeof ASSET_EXTS)[number];

/**
 * 规范化图片扩展名：去空格并转小写，非法值抛 400。
 *
 * 扩展名只由服务端按 MIME 映射产生，不能直接采信上传文件名。
 */
export function normalizeAssetExt(ext: string): AssetExt {
  const normalized = typeof ext === 'string' ? ext.trim().toLowerCase() : '';
  if (!(ASSET_EXTS as readonly string[]).includes(normalized)) {
    throw new BadRequestException(
      `图片扩展名非法：仅支持 ${ASSET_EXTS.join('/')}，收到 ${String(ext)}`,
    );
  }
  return normalized as AssetExt;
}

/** 对象名 `<sha>.<ext>`，sha/ext 均在此校验。 */
export function assetObjectName(sha: string, ext: string): string {
  assertValidSha(sha);
  return `${sha}.${normalizeAssetExt(ext)}`;
}

/** 本地路径与 S3 key 共用的前缀：`<sha 前 2 位>`。 */
export function assetShard(sha: string): string {
  assertValidSha(sha);
  return sha.slice(0, 2);
}

/** S3 对象键：`assets/<sha 前 2 位>/<sha>.<ext>`（PRD 8.3）。 */
export function assetKey(sha: string, ext: string): string {
  return `assets/${assetShard(sha)}/${assetObjectName(sha, ext)}`;
}