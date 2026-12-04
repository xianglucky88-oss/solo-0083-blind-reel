import { sample } from '../room/sample.js';
import { controlSample } from '../room/control-tone.js';
import { common } from '../listening/compatibility.js';
import { prepare, prepareExam } from '../listening/prepare.js';
import { measure } from '../listening/measure.js';
import { wave } from '../listening/wave.js';
import { openSession } from '../listening/session.js';
import { validationPositionCombos, chooseValidationPositions, createPlan } from '../listening/layout.js';
const [a, b] = sample();
const ready = () => prepare(a, b, { start: .25, end: 2 });
const create = () => openSession(ready(), 4, n => n - 1);
const complete = () => { const s = create(); ['A','A','B','B'].forEach(g => s.submit(g)); return s.result(); };
// 确定性随机：任意 bound 都取最后一个合法下标，便于场景可复现。
const fixed = n => n - 1;
const readyExam = () => prepareExam({
  formal: { pair: sample(), settings: { start: .25, end: 2 } },
  validation: { pair: controlSample(), startSeconds: 0 }
});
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
  validationLayout() {
    const table = {};
    for (const [formal, validation] of [[4, 2], [8, 2], [12, 2], [24, 2], [4, 4], [8, 4], [12, 4], [20, 4], [24, 4]]) {
      const combos = validationPositionCombos(formal, validation);
      let picked = null;
      let pickedError = null;
      try { picked = chooseValidationPositions(formal, validation, fixed); }
      catch (error) { pickedError = error.message; }
      table[`${formal}+${validation}`] = {
        combos: combos.length,
        first: combos[0] ?? null,
        last: combos.at(-1) ?? null,
        picked,
        pickedError
      };
    }
    return table;
  },
  validationMatching() {
    const prepared = readyExam();
    return {
      targetRms: prepared.target,
      rate: prepared.rate,
      channels: prepared.channels,
      sampleCounts: {
        formal: prepared.formal.segment.end - prepared.formal.segment.start,
        validation: prepared.validation.segment.end - prepared.validation.segment.start
      },
      levels: {
        formalA: measure(prepared.formal.tracks.A),
        formalB: measure(prepared.formal.tracks.B),
        validationA: measure(prepared.validation.tracks.A),
        validationB: measure(prepared.validation.tracks.B)
      },
      applied: {
        target: prepared.target,
        formal: prepared.formal.applied,
        validation: prepared.validation.applied
      }
    };
  },
  validationBlind() {
    const prepared = readyExam();
    const session = openSession(prepared, { formal: 4, validation: 2, minimum: 2 }, fixed);
    const firstStatus = session.status();
    const firstX = session.audio('X');
    const firstRoutedToFormalA = firstX === prepared.formal.tracks.A;
    session.submit('A');
    const secondStatus = session.status();
    const secondX = session.audio('X');
    const secondRoutedToValidationA = secondX === prepared.validation.tracks.A;
    let locked = null;
    try { session.result(); } catch (error) { locked = error.message; }
    return { firstStatus, secondStatus, firstRoutedToFormalA, secondRoutedToValidationA, lockedBeforeComplete: locked };
  },
  validationPass() {
    const formal = 4, validation = 2;
    const prepared = readyExam();
    const plan = createPlan(formal, validation, fixed);
    const session = openSession(prepared, { formal, validation, minimum: validation }, fixed);
    plan.forEach(round => session.submit(round.identity));
    return session.result();
  },
  validationGate() {
    const formal = 4, validation = 2;
    const prepared = readyExam();
    const plan = createPlan(formal, validation, fixed);
    const session = openSession(prepared, { formal, validation, minimum: 2 }, fixed);
    // 确定性计划中校验身份为 A、B；全程猜 A，校验只命中 1 次，低于锁定最低值 2。
    plan.forEach(() => session.submit('A'));
    const result = session.result();
    return {
      status: session.status(),
      validationPositions: result.validationPositions,
      formalCorrect: result.formalCorrect,
      validationCorrect: result.validationCorrect,
      minimum: result.minimumValidationCorrect,
      validationPassed: result.validationPassed,
      formalProbability: result.probability,
      formalRows: result.formal.rows,
      validationRows: result.validation.rows,
      downloadContainsBothGroups: Boolean(result.formal && result.validation && result.rounds.length === 6)
    };
  }
};
