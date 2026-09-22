const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const BASE = ALPHABET.length;

export function encodeBase62(value: number): string {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`encodeBase62 expects a non-negative integer, got ${value}`);
  }
  if (value === 0) return ALPHABET[0]!;

  let n = value;
  let result = "";
  while (n > 0) {
    result = ALPHABET[n % BASE]! + result;
    n = Math.floor(n / BASE);
  }
  return result;
}

export function decodeBase62(code: string): number {
  let value = 0;
  for (const char of code) {
    const digit = ALPHABET.indexOf(char);
    if (digit === -1) {
      throw new RangeError(`Invalid base62 character '${char}' in code '${code}'`);
    }
    value = value * BASE + digit;
  }
  return value;
}
