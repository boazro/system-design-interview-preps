import { encodeBase62 } from "./base62.js";

export const SHORT_CODE_LENGTH = 7;

/**
 * 62^6 is the smallest counter value whose base62 encoding is naturally
 * 7 characters long. Starting the counter here means every generated code
 * is 7 chars without needing to left-pad (padding a base62 code with '0'
 * shifts its numeric value, so padding is not safe — offsetting the
 * counter is).
 */
export const COUNTER_START = 62 ** (SHORT_CODE_LENGTH - 1);

export function toShortCode(counterValue: number): string {
  const id = COUNTER_START + counterValue;
  const code = encodeBase62(id);
  if (code.length !== SHORT_CODE_LENGTH) {
    throw new RangeError(
      `Counter exhausted the ${SHORT_CODE_LENGTH}-character short code keyspace (62^${SHORT_CODE_LENGTH} codes)`
    );
  }
  return code;
}
