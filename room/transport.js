import { audioBuffer } from './buffer.js';
export function transport() {
  let context, source, anchor = 0, cursor = 0, generation = 0;
  function stop(reset = true) {
    generation++;
    if (source) {
      if (!reset) cursor += context.currentTime - anchor;
      source.onended = null;
      source.stop(); source.disconnect(); source = null;
    }
    if (reset) cursor = 0;
  }
  async function play(tracks, rate) {
    stop(false);
    const request = generation;
    context ??= new AudioContext();
    await context.resume();
    if (request !== generation) return false;
    const next = context.createBufferSource();
    next.buffer = audioBuffer(context, tracks, rate);
    if (cursor >= next.buffer.duration) cursor = 0;
    next.connect(context.destination);
    anchor = context.currentTime;
    next.start(anchor, cursor);
    source = next;
    source.onended = () => { next.disconnect(); source = null; cursor = 0; };
    return true;
  }
  return { stop, play };
}
