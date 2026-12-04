import { grade } from './answers.js';
import { tail } from './chance.js';
export function receipt(assignments, guesses, prepared) {
  const rounds = grade(assignments, guesses), correct = rounds.filter(row => row.correct).length;
  return { rounds, count: rounds.length, correct, probability: tail(rounds.length, guesses.filter(x => x === 'A').length, assignments.length / 2, correct),
    compact: prepared.compact ? compactReceipt(prepared.compact) : null,
    match: { rate: prepared.rate, segment: prepared.segment, measured: prepared.measured, applied: prepared.applied } };
}

// 收据只保留可核对的区间与时长数据，不含任何函数。
function compactReceipt(plan) {
  return {
    enabled: true,
    rate: plan.rate,
    segment: { ...plan.segment },
    options: { ...plan.options },
    originalSeconds: plan.originalSeconds,
    processedSeconds: plan.processedSeconds,
    reductionSeconds: plan.reductionSeconds,
    deletedSamples: plan.deleted,
    cuts: plan.cuts.map(cut => ({
      id: cut.id,
      run: { from: cut.runFrom, to: cut.runTo },
      removed: { from: cut.from, to: cut.to, seconds: cut.deletedSeconds },
      retainedHeadSeconds: cut.keepHeadSeconds,
      retainedTailSeconds: cut.keepTailSeconds
    }))
  };
}
