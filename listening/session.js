import { answer } from './answers.js';
import { receipt, examReceipt } from './receipt.js';
import { createPlan } from './layout.js';
import { TRIAL_COUNTS, VALIDATION_COUNTS } from './policy.js';

export function openSession(prepared, spec, random) {
  // 兼容原签名：openSession(prepared, 轮数, random) 为纯正式轮流程。
  const config = typeof spec === 'number' ? { formal: spec } : (spec ?? {});
  const formalCount = config.formal ?? config.count;
  const validationCount = config.validation ?? 0;
  const minimumValidationCorrect = config.minimum ?? validationCount;
  if (!TRIAL_COUNTS.includes(formalCount)) throw Error('轮数必须选择一种偶数场次规格');
  if (validationCount !== 0) {
    if (!VALIDATION_COUNTS.includes(validationCount)) throw Error('校验轮数只能是 2 或 4');
    if (!Number.isInteger(minimumValidationCorrect) || minimumValidationCorrect < 1 || minimumValidationCorrect > validationCount) {
      throw Error('校验合格最低命中数须在 1 到校验轮数之间，并在开场时锁定');
    }
  }

  const plan = createPlan(formalCount, validationCount, random);
  const legacyOrder = plan.map(round => round.identity);
  const guesses = [];
  let completed = null;
  const active = () => guesses.length < plan.length;
  function requireActive() { if (!active()) throw Error('听测已交卷'); }
  const tracksFor = round => {
    if (round.kind === 'formal') return prepared.formal ? prepared.formal.tracks : prepared.tracks;
    return prepared.validation.tracks;
  };

  return Object.freeze({
    // 进度只暴露总轮数与已答数，不含轮次种类或校验位置。
    status: () => ({ count: plan.length, answered: guesses.length, phase: active() ? 'listening' : 'revealed' }),
    audio(choice) {
      requireActive();
      if (!['A', 'B', 'X'].includes(choice)) throw Error('未知试听源');
      const round = plan[guesses.length];
      const tracks = tracksFor(round);
      return tracks[choice === 'X' ? round.identity : choice];
    },
    submit(choice) {
      requireActive();
      guesses.push(answer(choice));
      if (!active()) {
        completed = validationCount === 0
          ? receipt(legacyOrder, guesses, prepared)
          : examReceipt(plan, guesses, prepared, { minimumValidationCorrect });
      }
    },
    result() {
      if (!completed) throw Error('所有轮次作答后才能揭晓');
      return structuredClone(completed);
    }
  });
}
