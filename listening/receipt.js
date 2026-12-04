import { grade } from './answers.js';
import { tailExact } from './chance.js';
import { hitDistribution, tailCounts, ratioOf } from './run-rules.js';

/**
 * 闭卷收据：轮次明细、命中数、以及在“本场规则对应的全部合法轮序”中
 * 达到本次命中数或更高的准确比例。rule 由开场会话冻结后传入：
 *   { mode: 'balance', count }
 *   { mode: 'run-cap', count, maxRun }
 * 旧调用方不传 rule 时保持旧平衡模式的计算与字段。
 */
export function receipt(assignments, guesses, prepared, rule = { mode: 'balance' }) {
  const rounds = grade(assignments, guesses);
  const correct = rounds.filter(row => row.correct).length;
  const count = rounds.length;
  const base = {
    schema: 2,
    rounds,
    count,
    correct,
    match: { rate: prepared.rate, segment: prepared.segment, measured: prepared.measured, applied: prepared.applied }
  };

  if (rule.mode === 'run-cap') {
    const n = Number(rule.count ?? assignments.length);
    const maxRun = Number(rule.maxRun);
    if (n !== count || n !== assignments.length) throw Error('收据轮数与本场规则不一致');
    const { distribution } = hitDistribution(n, maxRun, guesses);
    const { favorable, total } = tailCounts(distribution, correct);
    return {
      ...base,
      mode: 'run-cap',
      rule: { mode: 'run-cap', count: n, halves: n / 2, maxRun, universe: total.toString() },
      probability: ratioOf(favorable, total),
      tail: { favorable: favorable.toString(), total: total.toString() }
    };
  }

  const positiveGuesses = guesses.filter(x => x === 'A').length;
  const positiveAssignments = assignments.length / 2;
  const { favorable, total } = tailExact(count, positiveGuesses, positiveAssignments, correct);
  return {
    ...base,
    mode: 'balance',
    rule: { mode: 'balance', count, halves: count / 2, maxRun: null, universe: String(total) },
    probability: favorable / total,
    tail: { favorable: String(favorable), total: String(total) }
  };
}
