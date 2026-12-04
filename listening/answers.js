export function answer(guess) {
  if (!['A', 'B'].includes(guess)) throw Error('请选择 X 与 A 或 B 相同');
  return guess;
}
export function grade(assignments, guesses) {
  return guesses.map((guess, index) => ({ round: index + 1, guess, identity: assignments[index], correct: guess === assignments[index] }));
}

/** 校验组织者输入的一小串循环假想答案，返回规范化后的大写串。 */
export function normalizePattern(pattern) {
  if (typeof pattern !== 'string') throw Error('假想答案串须为只含 A、B 的文本');
  const clean = pattern.trim().toUpperCase();
  if (!clean) throw Error('请填写一小串会循环使用的假想答案（如 AABB）');
  if (!/^[AB]+$/.test(clean)) throw Error('假想答案串只能由 A、B 组成');
  return clean;
}

/** 把短答案串按位置循环展开到 count 轮；不读取、不生成任何正式轮序。 */
export function cyclicAnswers(pattern, count) {
  const clean = normalizePattern(pattern);
  const n = Number(count);
  if (!Number.isInteger(n) || n <= 0) throw Error('候选轮数须为正整数');
  return Array.from({ length: n }, (_, index) => clean[index % clean.length]);
}
