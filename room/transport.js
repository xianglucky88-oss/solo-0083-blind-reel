import { audioBuffer } from './buffer.js';
export function transport(makeContext = () => new AudioContext()) {
  let context, cursor = 0, generation = 0, active = null;
  function clock() {
    const stamp = context.getOutputTimestamp?.();
    return stamp && Number.isFinite(stamp.contextTime) && stamp.contextTime > 0 ? stamp.contextTime : context.currentTime;
  }
  function frames(state) {
    if (!state.started) return 0;
    const total = state.length - state.from;
    const elapsed = Math.max(0, clock() - state.anchor);
    return Math.min(Math.floor(elapsed * state.rate + 1e-6), total);
  }
  function flush(state = active) {
    if (!state) return 0;
    const count = frames(state);
    if (count <= 0 || state.space.sealed()) return 0;
    state.space.mark(state.choice, state.from, state.from + count);
    return count;
  }
  function stop(reset = true) {
    generation++;
    if (active) {
      const state = active;
      flush(state);
      if (!reset) cursor = state.from + frames(state);
      state.source.onended = null;
      try { state.source.stop(); } catch {}
      state.source.disconnect();
      active = null;
    }
    if (reset) cursor = 0;
  }
  async function play(tracks, rate, choice, space) {
    stop(false);
    const request = generation;
    context ??= makeContext();
    await context.resume();
    if (request !== generation) return false;
    if (cursor >= tracks[0].length) cursor = 0;
    const next = context.createBufferSource();
    next.buffer = audioBuffer(context, tracks, rate);
    next.connect(context.destination);
    const state = { choice, space, rate, length: tracks[0].length, from: cursor, anchor: context.currentTime, started: false, source: next };
    next.onended = () => {
      if (request !== generation || active !== state) return;
      flush(state);
      next.disconnect();
      active = null;
      cursor = 0;
    };
    next.start(state.anchor, cursor / rate);
    state.started = true;
    active = state;
    return true;
  }
  return {
    stop,
    play,
    flush: () => flush(),
    playing: () => Boolean(active),
    position: () => active ? active.from + frames(active) : cursor
  };
}
