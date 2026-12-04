import { sample } from '../room/sample.js';
import { common } from '../listening/compatibility.js';
import { prepare } from '../listening/prepare.js';
import { measure } from '../listening/measure.js';
import { wave } from '../listening/wave.js';
import { openSession } from '../listening/session.js';
import { enumerateLegal, hitDistribution, tailCounts, ratioOf } from '../listening/run-rules.js';
import { planSession } from '../listening/planner.js';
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
function describeAnswer(n, maxRun, answer) {
  const { distribution, total } = hitDistribution(n, maxRun, answer.split(''));
  const tailAt = score => {
    const { favorable } = tailCounts(distribution, score);
    return { score, favorable: favorable.toString(), total: total.toString(), probability: ratioOf(favorable, total) };
  };
  return {
    answer,
    scores: enumerateLegal(n, maxRun).map(seq => ({ sequence: seq, hits: [...seq].filter((c, i) => c === answer[i]).length })),
    distribution: distribution.map(w => w.toString()),
    tailAtPerfect: tailAt(n),
    tailAtTwo: tailAt(2)
  };
}
const createCapped = (maxRun, random = () => 0) => openSession(ready(), 4, { mode: 'run-cap', maxRun, random });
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
  cap() {
    // 题设关键不变量：n=4、上限 1 时只有 ABAB/BABA；
    // 交替答 ABAB 有一半机会全对；AABB 对任一合法轮序都恰好对两个。
    const legal = enumerateLegal(4, 1);
    return { rule: { count: 4, maxRun: 1 }, legalSequences: legal, alternating: describeAnswer(4, 1, 'ABAB'), pairRun: describeAnswer(4, 1, 'AABB') };
  },
  'cap-session'() {
    const s = createCapped(1); // 确定性随机始终选首个可行符号 → 抽到字典序最小合法轮序 ABAB
    ['A', 'A', 'B', 'B'].forEach(g => s.submit(g));
    const r = s.result();
    return { rule: r.rule, drawnIdentities: r.rounds.map(row => row.identity), guesses: r.rounds.map(row => row.guess), correct: r.correct, probability: r.probability, tail: r.tail };
  },
  'cap-alternate'() {
    const s = createCapped(1);
    ['A', 'B', 'A', 'B'].forEach(g => s.submit(g));
    const r = s.result();
    return { rule: r.rule, correct: r.correct, probability: r.probability, tail: r.tail };
  },
  planner() {
    return planSession({ pattern: 'AABB', counts: [4, 8, 12], maxRuns: [1, 2, 3], target: 0.05 });
  },
  'planner-alt'() {
    return planSession({ pattern: 'AB', counts: [4, 8], maxRuns: [1, 2, 3], target: 0.05 });
  },
  'planner-none'() {
    return planSession({ pattern: 'AABB', candidates: [{ count: 4, maxRun: 1 }], target: 0.05 });
  }
};
