export function randomIndex(bound) {
  const word = new Uint32Array(1), limit = 2 ** 32 - (2 ** 32 % bound);
  do { globalThis.crypto.getRandomValues(word); } while (word[0] >= limit);
  return word[0] % bound;
}
