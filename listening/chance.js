import { combinations } from './combinations.js';
export function tail(N, positiveGuesses, positiveAssignments, score) {
  let favorable = 0;
  for (let hits = 0; hits <= positiveAssignments; hits++) {
    const correct = N - positiveGuesses - positiveAssignments + 2 * hits;
    if (correct >= score) favorable += combinations(positiveGuesses, hits) * combinations(N - positiveGuesses, positiveAssignments - hits);
  }
  return favorable / combinations(N, positiveAssignments);
}

// 盲补听模式：部分轮位最终弃答。弃答轮不产生判断，但仍占开场平衡轮序
// 里的名额——隐藏分配仍是恰好 positiveAssignments 个 A（N 个轮位）。
// guesses 按原轮位排列，元素为 'A'、'B' 或 null（弃答）。
// 枚举 A 身份在三组位置（猜 A / 猜 B / 弃答）中的分布，
// 返回随机匹配下命中数达到 score 及以上的精确概率。
export function tailWithAbstentions(guesses, positiveAssignments, score) {
  const N = guesses.length;
  const guessA = guesses.filter(g => g === 'A').length;
  const guessB = guesses.filter(g => g === 'B').length;
  const abstained = N - guessA - guessB;
  let favorable = 0;
  for (let x = 0; x <= guessA; x++) {
    for (let u = 0; u <= guessB; u++) {
      const w = positiveAssignments - x - u;
      if (w < 0 || w > abstained) continue;
      const hits = x + (guessB - u);
      if (hits >= score) {
        favorable += combinations(guessA, x)
          * combinations(guessB, u)
          * combinations(abstained, w);
      }
    }
  }
  return favorable / combinations(N, positiveAssignments);
}
