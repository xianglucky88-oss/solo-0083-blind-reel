import { grade } from './answers.js';
import { tail } from './chance.js';

export function receipt(assignments, guesses, prepared) {
  const rounds = grade(assignments, guesses), correct = rounds.filter(row => row.correct).length;
  return { rounds, count: rounds.length, correct, probability: tail(rounds.length, guesses.filter(x => x === 'A').length, assignments.length / 2, correct),
    match: { rate: prepared.rate, segment: prepared.segment, measured: prepared.measured, applied: prepared.applied } };
}

function gradePlan(plan, guesses) {
  return plan.map((round, index) => ({
    round: round.position,
    kind: round.kind,
    index: round.index,
    guess: guesses[index],
    identity: round.identity,
    correct: guesses[index] === round.identity
  }));
}

function formalReport(rows) {
  const count = rows.length;
  const correct = rows.filter(row => row.correct).length;
  const guessA = rows.filter(row => row.guess === 'A').length;
  // 正式组沿用原有平衡口径：隐藏 A/B 各占一半，概率只按正式轮计算。
  const probability = tail(count, guessA, count / 2, correct);
  return { count, correct, guessA, probability, rows };
}

function matchInfo(prepared) {
  return {
    rate: prepared.rate,
    channels: prepared.channels,
    targetRms: prepared.target,
    peakLimit: 0.96,
    formal: { segment: prepared.formal.segment, measured: prepared.formal.measured, applied: prepared.formal.applied },
    validation: { segment: prepared.validation.segment, measured: prepared.validation.measured, applied: prepared.validation.applied }
  };
}

// 校验模式揭晓收据：正式组与校验组各自列明答案与命中；
// 校验命中低于开场锁定的最低值时，保留两组全部作答并停止给出正式轮随机匹配概率。
export function examReceipt(plan, guesses, prepared, options = {}) {
  const rounds = gradePlan(plan, guesses);
  const formalRows = rounds.filter(row => row.kind === 'formal');
  const validationRows = rounds.filter(row => row.kind === 'validation');
  const formal = formalReport(formalRows);
  const validationCount = validationRows.length;
  const validationCorrect = validationRows.filter(row => row.correct).length;
  const minimum = options.minimumValidationCorrect ?? validationCount;
  const validationPassed = validationCorrect >= minimum;
  const probability = validationPassed ? formal.probability : null;

  return {
    mode: 'validation',
    count: rounds.length,
    formalCount: formal.count,
    validationCount,
    minimumValidationCorrect: minimum,
    validationCorrect,
    validationPassed,
    validationPositions: validationRows.map(row => row.round),
    correct: rounds.filter(row => row.correct).length,
    formalCorrect: formal.correct,
    probability,
    formal: { count: formal.count, correct: formal.correct, probability, rows: formalRows },
    validation: { count: validationCount, correct: validationCorrect, minimum, passed: validationPassed, rows: validationRows },
    rounds,
    match: matchInfo(prepared)
  };
}
