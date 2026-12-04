import { balanced } from './order.js';
import { answer } from './answers.js';
import { receipt } from './receipt.js';
import { coverage } from './coverage.js';
export function openSession(prepared, count, random, minimum = 0) {
  const order = balanced(count, random), guesses = [], audited = [];
  let completed = null, space = fresh();
  const active = () => guesses.length < count;
  function requireActive() { if (!active()) throw Error('听测已交卷'); }
  function fresh() { return coverage(prepared.rate, prepared.segment.end - prepared.segment.start, minimum); }
  return Object.freeze({
    status() {
      return { count, answered: guesses.length, phase: active() ? 'listening' : 'revealed',
        ready: active() && space.ready(), coverage: active() ? space.read() : null };
    },
    audio(choice) {
      requireActive();
      if (!['A', 'B', 'X'].includes(choice)) throw Error('未知试听源');
      return prepared.tracks[choice === 'X' ? order[guesses.length] : choice];
    },
    space() { requireActive(); return space; },
    submit(choice, playback = {}) {
      requireActive();
      const guess = answer(choice);
      playback.flush?.();
      if (!space.ready()) throw Error('三路试听覆盖未达标，本轮不能作答');
      playback.stop?.();
      audited.push(space.seal());
      guesses.push(guess);
      if (active()) space = fresh();
      else completed = receipt(order, guesses, prepared, audited);
    },
    result() {
      if (!completed) throw Error('所有轮次作答后才能揭晓');
      return structuredClone(completed);
    }
  });
}
