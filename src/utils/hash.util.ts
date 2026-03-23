import { createHash } from 'crypto';

export function stableHash(input: string): string {
  return createHash('sha1').update(input).digest('hex').slice(0, 16);
}
