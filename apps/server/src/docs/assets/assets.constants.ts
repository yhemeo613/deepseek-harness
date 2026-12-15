import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import type { AssetExt } from '../storage/asset-path.js';

/** 单图上限 5MB（PRD 5.3）。 */
export const ASSET_MAX_BYTES = 5 * 1024 * 1024;

/** MIME → 落盘扩展名。jpeg 统一用 jpg，读取只依赖 doc_asset 记录。 */
export const ASSET_MIME_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
} as const satisfies Record<string, AssetExt>;

export type AssetMimeType = keyof typeof ASSET_MIME_EXT;

/** 资产相关业务错误码（body 统一 { code, message }）。 */
export const ASSET_ERROR_CODES = {
  TYPE: 'DOCS_400_ASSET_TYPE',
  MISSING: 'DOCS_400_ASSET_MISSING',
  TOO_LARGE: 'DOCS_413_ASSET_TOO_LARGE',
  NOT_FOUND: 'DOCS_404_ASSET_NOT_FOUND',
  SPACE_NOT_FOUND: 'DOCS_404_SPACE_NOT_FOUND',
  SPACE_ACCESS_DENIED: 'DOCS_403_SPACE_ACCESS',
  SPACE_DISABLED: 'DOCS_409_SPACE_DISABLED',
} as const;

/** 校验 MIME 并返回扩展名；不支持的类型抛 400。 */
export function resolveAssetExt(mimeType: string): AssetExt {
  const normalized = typeof mimeType === 'string' ? mimeType.trim().toLowerCase() : '';
  const ext = ASSET_MIME_EXT[normalized as AssetMimeType];
  if (!ext) {
    throw new BadRequestException({
      code: ASSET_ERROR_CODES.TYPE,
      message: '仅支持 png / jpeg / webp / gif 图片',
    });
  }
  return ext;
}

/** 5MB 上限校验；超出抛 413。 */
export function assertAssetSize(size: number): void {
  if (!Number.isFinite(size) || size <= 0) {
    throw new BadRequestException({
      code: ASSET_ERROR_CODES.MISSING,
      message: '图片内容为空',
    });
  }
  if (size > ASSET_MAX_BYTES) {
    throw new PayloadTooLargeException({
      code: ASSET_ERROR_CODES.TOO_LARGE,
      message: '单张图片不能超过 5MB',
    });
  }
}

/** 稳定内部地址：不落库、不存预签名 URL，历史版本不会裂图。 */
export function assetUrl(spaceId: string, sha256: string): string {
  return `/api/v1/docs/spaces/${spaceId}/assets/${sha256}`;
}