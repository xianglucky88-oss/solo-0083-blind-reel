import { combinations } from './combinations.js';

/**
 * 旧平衡模式：在全部 C(N, N/2) 个平衡分配中，
 * 按固定答案序列的 A 数量精确计算达到 score 或更高命中的计数。
 */
export function tailExact(N, positiveGuesses, positiveAssignments, score) {
  let favorable = 0;
  for (let hits = 0; hits <= positiveAssignments; hits++) {
    const correct = N - positiveGuesses - positiveAssignments + 2 * hits;
    if (correct >= score) favorable += combinations(positiveGuesses, hits) * combinations(N - positiveGuesses, positiveAssignments - hits);
  }
  return { favorable, total: combinations(N, positiveAssignments) };
}

export function tail(N, positiveGuesses, positiveAssignments, score) {
  const { favorable, total } = tailExact(N, positiveGuesses, positiveAssignments, score);
  return favorable / total;
}
