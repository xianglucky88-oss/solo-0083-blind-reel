import { sample } from '../room/sample.js';
import { common } from '../listening/compatibility.js';
import { prepare } from '../listening/prepare.js';
import { measure } from '../listening/measure.js';
import { wave } from '../listening/wave.js';
import { openSession } from '../listening/session.js';
import { transport } from '../room/transport.js';
const [a, b] = sample();
const ready = () => prepare(a, b, { start: .25, end: 2 });
const create = () => openSession(ready(), 4, n => n - 1);
const complete = () => { const s = create(); ['A','A','B','B'].forEach(g => s.submit(g)); return s.result(); };
function demoWave(source) {
  const frames = source.channels[0];
  const bytes = new ArrayBuffer(44 + frames.length * 2);
  const view = new DataView(bytes);
  for (const [at, word] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']]) [...word].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  for (const [at, n] of [[4,bytes.byteLength - 8],[16,16],[24,source.rate],[28,source.rate * 2],[40,frames.length * 2]]) view.setUint32(at, n, true);
  for (const [at,n] of [[20,1],[22,1],[32,2],[34,16]]) view.setUint16(at, n, true);
  frames.forEach((x,i) => view.setInt16(44 + 2 * i, Math.round(x * 32767), true));
  return bytes;
}
function fakeContext() {
  let gate = null;
  const ctx = {
    t: 0, delay: false, sources: [], destination: {},
    get currentTime() { return this.t; },
    getOutputTimestamp() { return { contextTime: this.t, performanceTime: this.t * 1000 }; },
    resume() {
      if (!this.delay) return Promise.resolve();
      if (!gate) gate = new Promise(resolve => { this.release = resolve; });
      return gate;
    },
    release() { this.delay = false; gate = null; this.release?.(); },
    createBuffer(channels, length, rate) {
      return { length, numberOfChannels: channels, duration: length / rate, data: [], copyToChannel(track, channel) { this.data[channel] = track; } };
    },
    createBufferSource() {
      const source = { connect() {}, disconnect() {}, start() {}, stop() {}, onended: null };
      source.finish = () => { const note = source.onended; if (note) note(); };
      this.sources.push(source);
      return source;
    },
    advance(seconds) { this.t += seconds; }
  };
  return ctx;
}
function offeredArgument(prepared, minimum) {
  try { openSession(prepared, 4, n => n, minimum); return { refused: false }; }
  catch (error) { return { refused: true, reason: error.message }; }
}
function summary(seen) {
  return { A: seen.A.frames, B: seen.B.frames, X: seen.X.frames, ready: ['A', 'B', 'X'].every(choice => seen[choice].met) };
}
async function coverageStory() {
  const prepared = ready(), rate = prepared.rate, minimum = 200;
  const ctx = fakeContext(), audio = transport(() => ctx);
  const exam = openSession(prepared, 4, n => n - 1, minimum);
  const gateRefusals = [offeredArgument(prepared, { A: 100, B: 100, X: 2000 }), offeredArgument(prepared, 2000)];
  const space = () => exam.space();
  ctx.delay = true;
  const waiting = audio.play(exam.audio('X'), rate, 'X', space());
  const replacement = audio.play(exam.audio('A'), rate, 'A', space());
  ctx.release();
  const replaced = { waitingReturned: await waiting, replacementStarted: await replacement };
  ctx.advance(.25); audio.flush();
  const afterFirstA = summary(exam.status().coverage);
  audio.stop();
  await audio.play(exam.audio('A'), rate, 'A', space());
  ctx.advance(.15); audio.flush();
  const afterReplayA = summary(exam.status().coverage);
  ctx.advance(.17); audio.flush();
  const afterContinuedA = summary(exam.status().coverage);
  await audio.play(exam.audio('X'), rate, 'X', space());
  ctx.advance(.10); audio.flush();
  let refused = null;
  try { exam.submit('A'); } catch (error) { refused = error.message; }
  const afterRefusal = { playing: audio.playing(), round: exam.status().answered, coverage: summary(exam.status().coverage) };
  ctx.advance(.15); audio.flush();
  await audio.play(exam.audio('B'), rate, 'B', space());
  ctx.advance(.20); audio.flush();
  const beforeAccept = summary(exam.status().coverage);
  let earlyReveal = null;
  try { exam.result(); } catch (error) { earlyReveal = error.message; }
  const priorSources = ctx.sources.slice();
  const lateCallbacks = priorSources.map(source => source.onended).filter(Boolean);
  const roundOneSpace = space();
  const playback = { flush: audio.flush, stop: () => audio.stop() };
  exam.submit('A', playback);
  const accepted = { playing: audio.playing(), phase: exam.status().phase, round: exam.status().answered };
  const roundTwoBefore = summary(exam.status().coverage);
  lateCallbacks.forEach(callback => callback());
  audio.flush();
  const roundTwoAfterLate = summary(exam.status().coverage);
  const sealedRejectsLateMark = roundOneSpace.mark('A', 5000, 6000) === false;
  const rounds = [];
  async function listenAll() {
    const seat = space();
    for (const choice of ['A', 'B', 'X']) {
      await audio.play(exam.audio(choice), rate, choice, seat);
      ctx.advance(.25); audio.flush();
    }
  }
  for (let index = 0; index < 3; index++) {
    await listenAll();
    const before = summary(exam.status().coverage);
    exam.submit(index % 2 ? 'B' : 'A', playback);
    rounds.push(before);
  }
  const result = exam.result();
  const audited = result.rounds.map(row => ({ round: row.round, guess: row.guess, identity: row.identity,
    A: row.coverage.A.frames, B: row.coverage.B.frames, X: row.coverage.X.frames,
    met: ['A', 'B', 'X'].every(choice => row.coverage[choice].met) }));
  return {
    gateRefusals,
    replaced,
    afterFirstA,
    afterReplayA,
    afterContinuedA,
    refusedWhilePlaying: refused,
    afterRefusal,
    beforeAccept,
    earlyReveal,
    accepted,
    roundTwoBefore,
    roundTwoAfterLate,
    sealedRejectsLateMark,
    laterRounds: rounds,
    audited,
    allRoundsAudited: audited.length === 4 && audited.every(row => row.met)
  };
}
export const scenarios = {
  import() { return common(wave(demoWave(a)), wave(demoWave(b))); },
  range() { return ready().segment; },
  offset() { const tracks = ready().tracks; return { sum: tracks.A[0].reduce((x, y) => x + y, 0) }; },
  matching() { const tracks = ready().tracks; return { A: measure(tracks.A), B: measure(tracks.B) }; },
  order() { const r = complete(); return r.rounds.map(row => row.identity); },
  switch() { const s = create(); return { same: s.audio('X') === s.audio('A'), distinct: s.audio('A') !== s.audio('B') }; },
  answer() { const s = create(); s.submit('A'); return s.status(); },
  reveal() { const s = create(); try { return s.result(); } catch (error) { return { locked: true, reason: error.message }; } },
  chance() { const r = complete(); return { correct: r.correct, probability: r.probability }; },
  receipt() { return complete(); },
  coverage() { return coverageStory(); }
};
