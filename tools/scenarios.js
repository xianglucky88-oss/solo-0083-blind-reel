import { sample } from '../room/sample.js';
import { common } from '../listening/compatibility.js';
import { prepare } from '../listening/prepare.js';
import { measure } from '../listening/measure.js';
import { wave } from '../listening/wave.js';
import { openSession } from '../listening/session.js';
import { numericReport } from './handoff-lab.js';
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
  handoff() {
    const r = numericReport();
    return {
      inputRate: r.inputRate, newRate: r.newRate,
      freezeSample: r.freezeSample, resumeSample: r.resumeSample,
      positionErrorUs: Number((r.positionErrorSeconds * 1e6).toFixed(3)),
      oneNewIntervalUs: Number((r.oneNewIntervalSeconds * 1e6).toFixed(3)),
      aliasRejectionDb: Number(r.alias.rejectionDb.toFixed(2)),
      aliasMeets45Db: r.aliasMeets45Db,
      naiveControlDb: Number(r.naiveControlDb.toFixed(2)),
      markersExact: r.markersExact,
      levelNeutral: r.levelNeutral
    };
  }
};
