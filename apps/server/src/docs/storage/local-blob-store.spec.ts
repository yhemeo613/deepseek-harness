import { BadRequestException, NotFoundException } from '@nestjs/common';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalBlobStore } from './local-blob-store.js';

const content = Buffer.from('hello 内容寻址 blob');
const sha = (seed: string): string => seed.repeat(64);

describe('LocalBlobStore', () => {
  let baseDir: string;
  let store: LocalBlobStore;

  beforeEach(async () => {
    baseDir = await mkdtemp(join(tmpdir(), 'blob-store-local-'));
    store = new LocalBlobStore(baseDir);
  });

  afterEach(async () => {
    await rm(baseDir, { recursive: true, force: true });
  });

  it('put 后可按 sha 读回，并落在 blobs/<前2位>/<sha>', async () => {
    const sha256 = sha('a');

    await store.put(sha256, content, 'text/plain');

    await expect(store.get(sha256)).resolves.toEqual(content);
    const fileStat = await stat(join(baseDir, 'blobs', 'aa', sha256));
    expect(fileStat.size).toBe(content.length);
  });

  it('相同内容重复 put 幂等：不新增文件、不残留临时文件', async () => {
    const sha256 = sha('b');

    await store.put(sha256, content);
    await store.put(sha256, content);

    await expect(store.get(sha256)).resolves.toEqual(content);
    const files = await readdir(join(baseDir, 'blobs', 'bb'));
    expect(files).toEqual([sha256]);
  });

  it('exists 反映 blob 是否存在', async () => {
    const sha256 = sha('c');

    await expect(store.exists(sha256)).resolves.toBe(false);
    await store.put(sha256, content);
    await expect(store.exists(sha256)).resolves.toBe(true);
  });

  it('delete 删除后可再次写入，且删除不存在的 blob 不报错', async () => {
    const sha256 = sha('d');

    await expect(store.delete(sha256)).resolves.toBeUndefined();

    await store.put(sha256, content);
    await store.delete(sha256);
    await expect(store.exists(sha256)).resolves.toBe(false);
    await expect(store.get(sha256)).rejects.toBeInstanceOf(NotFoundException);

    await store.put(sha256, content);
    await expect(store.get(sha256)).resolves.toEqual(content);
  });

  it('读取不存在的合法 sha 抛 NotFoundException', async () => {
    await expect(store.get(sha('e'))).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each([
    ['空串', ''],
    ['长度不足', 'a'.repeat(63)],
    ['超长', 'a'.repeat(65)],
    ['大写十六进制', 'A'.repeat(64)],
    ['非十六进制字符', 'g'.repeat(64)],
    ['非字符串', undefined as unknown as string],
  ])('非法 sha（%s）四个方法均拒绝', async (_label, invalid) => {
    await expect(store.put(invalid, content)).rejects.toBeInstanceOf(BadRequestException);
    await expect(store.get(invalid)).rejects.toBeInstanceOf(BadRequestException);
    await expect(store.exists(invalid)).rejects.toBeInstanceOf(BadRequestException);
    await expect(store.delete(invalid)).rejects.toBeInstanceOf(BadRequestException);
  });

  describe('图片资产', () => {
    it('putAsset 落在 assets/<前2位>/<sha>.<ext>，可按 ext 读回', async () => {
      const sha256 = sha('f');

      await store.putAsset(sha256, 'png', content, 'image/png');

      await expect(store.getAsset(sha256, 'png')).resolves.toEqual(content);
      const fileStat = await stat(join(baseDir, 'assets', 'ff', `${sha256}.png`));
      expect(fileStat.size).toBe(content.length);
    });

    it('相同 sha + ext 重复写入幂等，不残留临时文件', async () => {
      const sha256 = sha('1');

      await store.putAsset(sha256, 'jpg', content, 'image/jpeg');
      await store.putAsset(sha256, 'jpg', content, 'image/jpeg');

      const files = await readdir(join(baseDir, 'assets', '11'));
      expect(files).toEqual([`${sha256}.jpg`]);
    });

    it('同一 sha 的不同扩展名互不覆盖', async () => {
      const sha256 = sha('2');
      const other = Buffer.from('different bytes');

      await store.putAsset(sha256, 'png', content, 'image/png');
      await store.putAsset(sha256, 'webp', other, 'image/webp');

      await expect(store.getAsset(sha256, 'png')).resolves.toEqual(content);
      await expect(store.getAsset(sha256, 'webp')).resolves.toEqual(other);
    });

    it('扩展名统一小写，非法扩展名拒绝', async () => {
      const sha256 = sha('3');

      await store.putAsset(sha256, 'GIF', content, 'image/gif');
      await expect(store.getAsset(sha256, 'gif')).resolves.toEqual(content);
      await expect(store.getAsset(sha256, 'svg')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('读取不存在的图片抛 NotFoundException', async () => {
      await expect(store.getAsset(sha('4'), 'jpeg')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('非法 sha 的图片读写均拒绝', async () => {
      await expect(
        store.putAsset('not-a-sha', 'png', content, 'image/png'),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(store.getAsset('not-a-sha', 'png')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });
});