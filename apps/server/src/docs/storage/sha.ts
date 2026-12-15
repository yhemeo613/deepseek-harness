import { BadRequestException } from '@nestjs/common';

/** 内容寻址主键：64 位小写十六进制 sha256。 */
export const SHA256_PATTERN = /^[a-f0-9]{64}$/;

/** 校验 sha256，非法输入抛 BadRequestException（对外表现为 400）。 */
export function assertValidSha(sha: string): void {
  if (typeof sha !== 'string' || !SHA256_PATTERN.test(sha)) {
    throw new BadRequestException('sha256 非法：必须是 64 位小写十六进制字符串');
  }
}