import { grade } from './answers.js';
import { tail, tailWithAbstentions } from './chance.js';
export function receipt(assignments, guesses, prepared) {
  const rounds = grade(assignments, guesses), correct = rounds.filter(row => row.correct).length;
  return { rounds, count: rounds.length, correct, probability: tail(rounds.length, guesses.filter(x => x === 'A').length, assignments.length / 2, correct),
    match: { rate: prepared.rate, segment: prepared.segment, measured: prepared.measured, applied: prepared.applied } };
}

// 盲补听收据：rows 按原轮位排列，每项含 identity 与 guess（'A'|'B'|null）。
// 弃答不得分，但轮位仍计入平衡分配的分母；全部弃答时没有有效判断。
export function makeupReceipt(rows, prepared) {
  const count = rows.length;
  const correct = rows.filter(row => row.correct).length;
  const judged = rows.filter(row => !row.abstained).length;
  const probability = judged === 0
    ? null
    : tailWithAbstentions(rows.map(row => row.guess), count / 2, correct);
  return {
    mode: 'makeup',
    rounds: rows.map(row => ({ ...row })),
    count,
    correct,
    judged,
    abstained: count - judged,
    probability,
    match: { rate: prepared.rate, segment: prepared.segment, measured: prepared.measured, applied: prepared.applied }
  };
}
