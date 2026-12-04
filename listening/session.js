import { balanced } from './order.js';
import { answer } from './answers.js';
import { receipt } from './receipt.js';
import { openMakeupSession } from './makeup.js';
export { openMakeupSession };
export function openSession(prepared, count, random, options = {}) {
  if (options.makeup) return openMakeupSession(prepared, count, random);
  const order = balanced(count, random), guesses = [];
  let completed = null;
  const active = () => guesses.length < count;
  function requireActive() { if (!active()) throw Error('听测已交卷'); }
  return Object.freeze({
    mode: 'normal',
    status: () => ({ mode: 'normal', count, answered: guesses.length, phase: active() ? 'listening' : 'revealed' }),
    audio(choice) {
      requireActive();
      if (!['A', 'B', 'X'].includes(choice)) throw Error('未知试听源');
      return prepared.tracks[choice === 'X' ? order[guesses.length] : choice];
    },
    submit(choice) {
      requireActive();
      guesses.push(answer(choice));
      if (!active()) completed = receipt(order, guesses, prepared);
    },
    result() {
      if (!completed) throw Error('所有轮次作答后才能揭晓');
      return structuredClone(completed);
    }
  });
}
