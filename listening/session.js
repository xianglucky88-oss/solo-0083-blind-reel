import { balanced } from './order.js';
import { drawCappedSequence } from './run-rules.js';
import { answer } from './answers.js';
import { receipt } from './receipt.js';
import { randomIndex } from './random.js';

/**
 * 开启一场听测。
 * 新签名：openSession(prepared, count, { mode, maxRun, random })
 *   mode: 'balance'（默认，旧平衡模式：A/B 各半、不限制连号）
 *   mode: 'run-cap'（A/B 各半且最长同侧连号 ≤ maxRun，全部合法轮序等概率）
 * 兼容旧签名：openSession(prepared, count, randomFn)。
 * 规则在开场时冻结；开始后页面设置区整体锁定。
 */
export function openSession(prepared, count, options = {}) {
  const opts = typeof options === 'function' ? { random: options } : (options ?? {});
  const mode = opts.mode === 'run-cap' ? 'run-cap' : 'balance';
  const random = opts.random ?? randomIndex;

  let order;
  let rule;
  if (mode === 'run-cap') {
    const maxRun = opts.maxRun ?? opts.cap;
    order = drawCappedSequence(count, maxRun, random);
    rule = Object.freeze({ mode: 'run-cap', count: order.length, maxRun: Number(maxRun) });
  } else {
    order = balanced(count, random);
    rule = Object.freeze({ mode: 'balance', count: order.length });
  }

  const guesses = [];
  let completed = null;
  const active = () => guesses.length < count;
  function requireActive() { if (!active()) throw Error('听测已交卷'); }
  return Object.freeze({
    status: () => ({ count, answered: guesses.length, phase: active() ? 'listening' : 'revealed', rule }),
    rule: () => rule,
    audio(choice) {
      requireActive();
      if (!['A', 'B', 'X'].includes(choice)) throw Error('未知试听源');
      return prepared.tracks[choice === 'X' ? order[guesses.length] : choice];
    },
    submit(choice) {
      requireActive();
      guesses.push(answer(choice));
      if (!active()) completed = receipt(order, guesses, prepared, rule);
    },
    result() {
      if (!completed) throw Error('所有轮次作答后才能揭晓');
      return structuredClone(completed);
    }
  });
}
