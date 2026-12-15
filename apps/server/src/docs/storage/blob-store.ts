/**
 * 内容寻址存储抽象：文档正文与解析产物共用。
 *
 * 约定：
 * - 入参 `sha` 为 64 位小写 sha256，实现方需校验；
 * - 相同 sha 重复 put 幂等，不重复占用空间；
 * - 桶/目录保持私有，读取必须经过业务层鉴权。
 */
export const BLOB_STORE = Symbol('BLOB_STORE');

export interface BlobStore {
  put(sha: string, data: Buffer, contentType?: string): Promise<void>;
  get(sha: string): Promise<Buffer>;
  exists(sha: string): Promise<boolean>;
  delete(sha: string): Promise<void>;

  /**
   * 富文本图片：`assets/<sha 前 2 位>/<sha>.<ext>`。
   *
   * 与文档 blob 分目录存放，避免图片覆盖同哈希的正文；
   * ext 仅允许 png/jpg/jpeg/webp/gif（小写），相同键重复写入幂等。
   *
   * 声明为可选是为了让仅消费正文 blob 的旧调用方（及其测试桩）无需改动；
   * 存储实现与图片业务必须使用 `AssetBlobStore` 的必选版本。
   */
  putAsset?(sha: string, ext: string, data: Buffer, contentType: string): Promise<void>;
  getAsset?(sha: string, ext: string): Promise<Buffer>;
}

/** 图片场景的完整存储契约：两个实现均提供，AssetsService 按此注入。 */
export interface AssetBlobStore extends BlobStore {
  putAsset(sha: string, ext: string, data: Buffer, contentType: string): Promise<void>;
  getAsset(sha: string, ext: string): Promise<Buffer>;
}