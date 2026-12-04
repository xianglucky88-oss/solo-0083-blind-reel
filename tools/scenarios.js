import { sample } from '../room/sample.js';
import { crossSample } from '../room/cross-sample.js';
import { common } from '../listening/compatibility.js';
import { prepare } from '../listening/prepare.js';
import { measure } from '../listening/measure.js';
import { wave } from '../listening/wave.js';
import { openSession } from '../listening/session.js';
import { prepareCross } from '../listening/cross-prepare.js';
import { lockCrossDesign, CONDITION_BY_ID, JOINT_DOMAIN_SIZE } from '../listening/cross-design.js';
import { openCrossSession } from '../listening/cross-session.js';
const [a, b] = sample();
const ready = () => prepare(a, b, { start: .25, end: 2 });
const create = () => openSession(ready(), 4, n => n - 1);
const complete = () => { const s = create(); ['A','A','B','B'].forEach(g => s.submit(g)); return s.result(); };
const [crossA, crossB] = crossSample();
const crossReady = () => prepareCross(crossA, crossB, { start: 0, end: 4 });
// 确定性交叉场：每格抽中索引 5（BBAA），混排不交换；脚本记录为同侧全中、异侧全错。
function canonicalCross() {
  const prepared = crossReady();
  const design = lockCrossDesign({ random: bound => bound - 1 });
  const session = openCrossSession(prepared, { design });
  for (let slot = 0; slot < 16; slot++) {
    const record = design.schedule[slot];
    const meta = CONDITION_BY_ID[record.conditionId];
    const identity = design.sequences[record.conditionId][record.cellRound - 1];
    session.submit(meta.sameSide ? identity : (identity === 'A' ? 'B' : 'A'));
  }
  return { design, session, receipt: session.result() };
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
  crossprepare() {
    const p = crossReady();
    return {
      rate: p.rate, channels: 2, gain: p.gain,
      globalPeakAfterDc: Number(p.globalPeakAfterDc.toFixed(6)),
      peakAfterGain: Number(p.peakAfterGain.toFixed(6)),
      ceiling: p.ceiling,
      conditions: p.conditions.map(c => {
        const silentIndex = c.earSide === 'L' ? 1 : 0;
        return {
          id: c.id, label: c.label, origSide: c.origSide, earSide: c.earSide,
          otherEarAllZeroA: c.tracks.A[silentIndex].every(x => x === 0),
          otherEarAllZeroB: c.tracks.B[silentIndex].every(x => x === 0),
          aShareSourceReference: c.tracks.A[c.earSide === 'L' ? 0 : 1] === p.channels.A[c.origSide]
        };
      })
    };
  },
  crossdesign() {
    const design = lockCrossDesign({ random: bound => bound - 1 });
    return {
      sequenceCount: design.sequenceCount,
      jointDomainSize: JOINT_DOMAIN_SIZE,
      sequences: design.sequenceDomain,
      positionChances: design.positionChances,
      sequenceIndices: design.sequenceIndices,
      schedule: design.schedule.map(slot => `${slot.slot}:${slot.conditionId}#${slot.cellRound}`)
    };
  },
  crossanswer() {
    const design = lockCrossDesign({ random: bound => bound - 1 });
    const s = openCrossSession(crossReady(), { design });
    s.submit('A');
    return s.status();
  },
  crossreveal() {
    const design = lockCrossDesign({ random: bound => bound - 1 });
    const s = openCrossSession(crossReady(), { design });
    try { return s.result(); } catch (error) { return { locked: true, reason: error.message }; }
  },
  crosschance() {
    const { receipt } = canonicalCross();
    return {
      correct: receipt.correct,
      hits: receipt.analysis.hits,
      differences: receipt.analysis.differences,
      interactionTest: receipt.analysis.random.tests.interaction,
      originalTest: receipt.analysis.random.tests.original,
      earTest: receipt.analysis.random.tests.ear
    };
  },
  crossreceipt() { return canonicalCross().receipt; }
};
