import { sample } from '../room/sample.js';
import { common } from '../listening/compatibility.js';
import { prepare } from '../listening/prepare.js';
import { measure } from '../listening/measure.js';
import { wave } from '../listening/wave.js';
import { openSession } from '../listening/session.js';
import { CalibrationError } from '../listening/calibration.js';
const [a, b] = sample();
const ready = () => prepare(a, b, { start: .25, end: 2 });
const create = () => openSession(ready(), 4, n => n - 1);
const complete = () => { const s = create(); ['A','A','B','B'].forEach(g => s.submit(g)); return s.result(); };

// 构造 B 电平沿时间缓慢漂移的双声道素材：前段偏轻、后段偏响，且左右声道幅度不同但共用增益
function driftPair() {
  const rate = 24000;
  const n = rate * 4;
  const time = i => i / rate;
  const tone = (i, note) => Math.sin(2 * Math.PI * time(i) * note);
  const aChannels = [0, 1].map(ch => Float32Array.from({ length: n }, (_, i) =>
    0.4 * (0.8 + 0.2 * Math.sin(2 * Math.PI * time(i) * 3)) * tone(i, 220) * (ch ? 0.8 : 1)));
  // B 的增益从 -4 dB 缓慢爬到 +3 dB
  const bChannels = [0, 1].map(ch => Float32Array.from({ length: n }, (_, i) => {
    const drift = 10 ** ((-4 + 7 * time(i) / 4) / 20);
    return 0.4 * drift * (0.8 + 0.2 * Math.sin(2 * Math.PI * time(i) * 3)) * tone(i, 220) * (ch ? 0.8 : 1);
  }));
  return [
    { rate, channels: aChannels },
    { rate, channels: bChannels }
  ];
}
const driftSettings = extra => ({
  start: 0, end: 4,
  calibration: { toleranceDb: 0.5, maxExtraDb: 8, slewDbPerSecond: 6, segments: [
    { start: 0.2, end: 0.7 }, { start: 1.6, end: 2.1 }, { start: 3.2, end: 3.7 }
  ], ...extra }
});
function expectFailure(build) {
  try {
    const prepared = build();
    return { failed: false, peak: measure(prepared.tracks.B).peak };
  } catch (error) {
    return { failed: true, code: error instanceof CalibrationError ? error.code : 'other', conflicts: error instanceof CalibrationError ? error.conflicts.map(c => c.type) : [error.message] };
  }
}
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
  calibration() {
    const [pa, pb] = driftPair();
    const plain = prepare(pa, pb, { start: 0, end: 4 });
    const prepared = prepare(pa, pb, driftSettings());
    const s = openSession(prepared, 4, n => n - 1);
    // A 必须与只做整体匹配时逐样点一致
    const aUntouched = prepared.tracks.A.every((track, ch) => track.every((v, i) => v === plain.tracks.A[ch][i]));
    // B 左右声道共用同一增益：逐样点比较两声道的（校准后 / 仅整体匹配后）比值
    const sharedGain = prepared.tracks.B[0].every((v, i) => {
      const base0 = plain.tracks.B[0][i];
      const base1 = plain.tracks.B[1][i];
      if (base0 === 0 || base1 === 0) return v === 0 && prepared.tracks.B[1][i] === 0;
      const g0 = v / base0;
      const g1 = prepared.tracks.B[1][i] / base1;
      return Math.abs(g0 - g1) / Math.max(g0, g1) < 1e-6;
    });
    return {
      plateaus: prepared.calibration.plateaus.map(p => ({ segment: p.segment, extraDb: +p.extraDb.toFixed(3), diffDb: +p.diffDb.toFixed(3), withinTolerance: p.withinTolerance })),
      minExtraDb: +prepared.calibration.summary.minExtraDb.toFixed(3),
      maxExtraDb: +prepared.calibration.summary.maxExtraDb.toFixed(3),
      bPeak: +measure(prepared.tracks.B).peak.toFixed(5),
      aUntouched, sharedGain,
      xUsesProcessedB: s.audio('X') === prepared.tracks.A || s.audio('X') === prepared.tracks.B
    };
  },
  calibrationSilence() {
    // 一个小段落在静音区：把 B 首段置零，触发原静音门槛，要求重选
    return expectFailure(() => {
      const [pa, pb] = driftPair();
      pb.channels.forEach(track => track.fill(0, Math.round(0.2 * 24000), Math.round(0.7 * 24000)));
      return prepare(pa, pb, driftSettings());
    });
  },
  calibrationSlew() {
    // 限速极低，相邻台面差无法在间距内完成
    return expectFailure(() => {
      const [pa, pb] = driftPair();
      return prepare(pa, pb, driftSettings({ slewDbPerSecond: 0.05 }));
    });
  },
  calibrationPeak() {
    // 首校准段持续部分很轻但含孤立中高峰：台面需要约 15 dB 提升，96% 峰值硬顶只允许约 10 dB，应拒绝且不削峰
    return expectFailure(() => {
      const rate = 24000, n = rate * 4;
      const time = i => i / rate;
      const s0 = Math.round(0.2 * rate), e0 = Math.round(0.7 * rate);
      const pa = { rate, channels: [Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin(2 * Math.PI * time(i) * 220))] };
      const b = Float32Array.from({ length: n }, (_, i) => {
        const t = time(i);
        if (i >= s0 && i < e0) return 0.05 * Math.sin(2 * Math.PI * t * 220) + (i === s0 + 100 ? 0.5 : 0);
        return 0.3 * Math.sin(2 * Math.PI * t * 220);
      });
      const pb = { rate, channels: [b] };
      return prepare(pa, pb, driftSettings({ maxExtraDb: 20, toleranceDb: 0.3, slewDbPerSecond: 100 }));
    });
  }
};
