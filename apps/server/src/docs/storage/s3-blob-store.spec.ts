import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { assetKey } from './asset-path.js';
import { S3BlobStore, blobKey, type S3BlobStoreConfig } from './s3-blob-store.js';

const sha256 = '0123456789abcdef'.repeat(4);

describe('S3 blobKey', () => {
  it('按 sha 前 2 位分目录，与 PRD 8.3 布局一致', () => {
    expect(blobKey(sha256)).toBe(`blobs/01/${sha256}`);
  });

  it('非法 sha 抛 BadRequestException', () => {
    expect(() => blobKey('not-a-sha')).toThrow(BadRequestException);
    expect(() => blobKey('A'.repeat(64))).toThrow(BadRequestException);
  });
});

describe('S3 assetKey', () => {
  it('图片落在 assets/<前2位>/<sha>.<ext>', () => {
    expect(assetKey(sha256, 'png')).toBe(`assets/01/${sha256}.png`);
  });

  it('扩展名统一小写，非法扩展名拒绝', () => {
    expect(assetKey(sha256, 'WEBP')).toBe(`assets/01/${sha256}.webp`);
    expect(() => assetKey(sha256, 'svg')).toThrow(BadRequestException);
    expect(() => assetKey(sha256, '../etc/passwd')).toThrow(BadRequestException);
  });

  it('非法 sha 拒绝', () => {
    expect(() => assetKey('not-a-sha', 'png')).toThrow(BadRequestException);
  });
});

describe('S3BlobStore 图片读写', () => {
  const config: S3BlobStoreConfig = {
    endpoint: 'http://minio:9000',
    region: 'us-east-1',
    bucket: 'docs',
    accessKeyId: 'test',
    secretAccessKey: 'test',
    forcePathStyle: true,
  };
  const content = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  let send: jest.MockedFunction<S3Client['send']>;
  let store: S3BlobStore;

  beforeEach(() => {
    send = jest.fn() as jest.MockedFunction<S3Client['send']>;
    store = new S3BlobStore(config, { send } as unknown as S3Client);
  });

  it('putAsset 先 HeadObject 去重，再按 ContentType 写入', async () => {
    send
      .mockRejectedValueOnce({ $metadata: { httpStatusCode: 404 } })
      .mockResolvedValueOnce({});

    await store.putAsset(sha256, 'PNG', content, 'image/png');

    expect(send).toHaveBeenCalledTimes(2);
    const head = send.mock.calls[0]![0];
    expect(head).toBeInstanceOf(HeadObjectCommand);
    expect((head as HeadObjectCommand).input).toMatchObject({
      Bucket: 'docs',
      Key: `assets/01/${sha256}.png`,
    });

    const put = send.mock.calls[1]![0];
    expect(put).toBeInstanceOf(PutObjectCommand);
    expect((put as PutObjectCommand).input).toMatchObject({
      Bucket: 'docs',
      Key: `assets/01/${sha256}.png`,
      Body: content,
      ContentType: 'image/png',
    });
  });

  it('对象已存在时 putAsset 不再上传', async () => {
    send.mockResolvedValueOnce({});

    await store.putAsset(sha256, 'gif', content, 'image/gif');

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0]).toBeInstanceOf(HeadObjectCommand);
  });

  it('getAsset 按 key 取回字节流', async () => {
    send.mockResolvedValueOnce({
      Body: { transformToByteArray: async () => new Uint8Array(content) },
    });

    await expect(store.getAsset(sha256, 'jpg')).resolves.toEqual(content);
    expect(send.mock.calls[0]![0]).toBeInstanceOf(GetObjectCommand);
    expect((send.mock.calls[0]![0] as GetObjectCommand).input).toMatchObject({
      Bucket: 'docs',
      Key: `assets/01/${sha256}.jpg`,
    });
  });

  it('getAsset 对象不存在映射为 NotFoundException', async () => {
    send.mockRejectedValueOnce({ name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });

    await expect(store.getAsset(sha256, 'png')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});