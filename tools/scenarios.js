import { sample } from '../room/sample.js';
import { common } from '../listening/compatibility.js';
import { prepare } from '../listening/prepare.js';
import { measure } from '../listening/measure.js';
import { wave } from '../listening/wave.js';
import { openSession } from '../listening/session.js';
import { prepareBands } from '../listening/band-prepare.js';
import { openBandSession } from '../listening/band-session.js';
import { judgeBands, bandProbability, criticalLevel } from '../listening/significance.js';
import { defineBands, edgesFromHz, bandOfBin } from '../listening/bands.js';
import { spliceBandChannel } from '../listening/splice.js';
import { sharedGain } from '../listening/shared-gain.js';
import { receiptCsv } from '../listening/band-receipt.js';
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
  bandPrepare() {
    const frameLength = Math.round(1.75 * a.rate);
    const edges = edgesFromHz([4000, 10000], frameLength, a.rate);
    const prepared = prepareBands(a, b, { start: .25, end: 2, edges });
    return {
      frameLength: prepared.frameLength,
      gain: prepared.gain,
      bands: prepared.bands,
      peaks: [prepared.reference.A, prepared.reference.B, ...prepared.bandsTracks].map(tracks => measure(tracks).peak),
      sameLength: prepared.bandsTracks.every(tracks => tracks[0].length === prepared.frameLength),
      noOffset: [prepared.reference.A, ...prepared.bandsTracks].every(tracks =>
        Math.abs(tracks[0].reduce((sum, x) => sum + x, 0)) < 1e-6)
    };
  },
  bandBoundary() {
    const n = 480, edge = 120;
    const base = Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * 37 * i / n));
    const tone = Float32Array.from({ length: n }, (_, i) => 0.5 * Math.cos(2 * Math.PI * edge * i / n));
    const changed = Float32Array.from(base, (x, i) => x + tone[i]);
    const bands = defineBands([edge], n);
    const lower = spliceBandChannel(base, changed, bands, 0);
    const upper = spliceBandChannel(base, changed, bands, 1);
    return {
      edgeGoesUpper: bandOfBin(bands, edge) === 1,
      lowerEqualsA: lower.every((x, i) => Math.abs(x - base[i]) < 1e-6),
      upperCarriesTone: upper.every((x, i) => Math.abs(x - base[i] - tone[i]) < n * 1e-6)
    };
  },
  sharedGain() {
    const quiet = [Float32Array.from({ length: 64 }, () => 0.1)];
    const loud = [Float32Array.from({ length: 64 }, () => 2)];
    const gain = sharedGain([quiet, loud]);
    return { gain, allScaledTogether: gain === 0.5, neverBoosted: sharedGain([[Float32Array.of(.2)]]) === 1 };
  },
  bandVerdict() {
    const two = judgeBands([8, 5], 0.05), four = judgeBands([8, 4, 4, 4], 0.05);
    return {
      pAllEight: bandProbability(8),
      criticalTwoBands: criticalLevel(0.05, 2),
      criticalFourBands: criticalLevel(0.05, 4),
      twoBandPasses: two.rows[0].passed,
      fourBandFails: four.rows.every(row => !row.passed),
      familyWiseBound: four.familyWiseBound
    };
  },
  bandSession() {
    const frameLength = Math.round(1.75 * a.rate);
    const edges = edgesFromHz([4000, 10000], frameLength, a.rate);
    const prepared = prepareBands(a, b, { start: .25, end: 2, edges });
    const session = openBandSession(prepared, bound => bound - 1);
    const lockedBeforeFinish = (() => { try { session.result(c => judgeBands(c, .05)); return false; } catch { return true; } })();
    for (let band = 0; band < prepared.bands.length; band++) {
      for (let round = 0; round < 8; round++) {
        const identity = session.audio('X') === prepared.reference.A ? 'A' : 'B';
        session.submit(identity);
      }
    }
    const result = session.result(correct => judgeBands(correct, .05));
    return {
      lockedBeforeFinish,
      fourAFourB: result.orders.every(order => order.filter(x => x === 'A').length === 4),
      allEight: result.bands.map(row => row.correct),
      csvLines: receiptCsv(result).trim().split('\n').length
    };
  }
};
