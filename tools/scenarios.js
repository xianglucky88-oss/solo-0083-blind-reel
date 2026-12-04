import { sample } from '../room/sample.js';
import { common } from '../listening/compatibility.js';
import { prepare } from '../listening/prepare.js';
import { measure } from '../listening/measure.js';
import { wave } from '../listening/wave.js';
import { openSession } from '../listening/session.js';
import { prepareFade } from '../listening/fade-prepare.js';
import { openFadeSession } from '../listening/fade-session.js';
import { createPlan, nextTierIndex, recordBlock } from '../listening/fade-plan.js';
const [a, b] = sample();
const ready = () => prepare(a, b, { start: .25, end: 2 });
const create = () => openSession(ready(), 4, n => n - 1);
const complete = () => { const s = create(); ['A','A','B','B'].forEach(g => s.submit(g)); return s.result(); };
// 确定性抽签：balanced(4, n => n-1) 固定为 [A,A,B,B]，据此构造指定命中数的答卷。
const guessesFor = (order, hits) => order.map((identity, index) =>
  index < order.length - hits ? (identity === 'A' ? 'B' : 'A') : identity);
// 2A/2B 平衡答卷且恰好 2 中（与 [A,A,B,B] 对照：第 1、3 轮错，第 2、4 轮对）。
const balancedTwoHits = ['B', 'A', 'B', 'A'];
const fadeRatios = [.125, .25, .5, .75];
const fixedOrder = ['A', 'A', 'B', 'B'];
const fadeReady = (ratios = fadeRatios, budget = 2) => prepareFade(a, b, { start: .25, end: 2, ratios, budget });
const runFade = (prepared, blockHits, confirmHits) => {
  const session = openFadeSession(prepared, n => n - 1);
  for (let block = 0; block < prepared.budget + 1; block++) {
    if (session.status().phase === 'revealed') break;
    const plan = block < prepared.budget ? blockHits[block] : confirmHits;
    if (plan === null) break;
    const answers = Array.isArray(plan) ? plan : guessesFor(fixedOrder, plan);
    // 每块四轮；提交前先问一次 X，模拟真实试听路径。
    for (let round = 0; round < 4; round++) { session.audio('X'); session.submit(answers[round]); }
  }
  return session.result();
};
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
  // 渐弱：纯调度规则——先最强、失败不挡住更弱档、每档最多一次、预算封顶。
  fadePlan() {
    const plan0 = createPlan(fadeRatios, 2);
    const strongest = nextTierIndex(plan0);
    const plan1 = recordBlock(plan0, strongest, false);
    const afterFail = nextTierIndex(plan1);
    let duplicateRejected = false;
    try { recordBlock(plan1, strongest, true); } catch { duplicateRejected = true; }
    const plan2 = recordBlock(plan1, afterFail, true);
    return {
      strongestIndex: strongest,
      weakerStillOpenAfterFail: afterFail,
      duplicateRejected,
      budgetExhausted: nextTierIndex(plan2),
      untestedWhenBudgetStops: plan2.ratios.map((_, index) => index)
        .filter(index => !plan2.tested.some(block => block.tierIndex === index))
    };
  },
  // 预算耗尽仍有未测档；探索有通过档但独立确认失败（确认块恰好 2 中，不足 3 中）。
  fadeBudget() {
    const result = runFade(fadeReady(fadeRatios, 2), [3, 3], balancedTwoHits);
    return {
      explorationBlocks: result.exploration.length,
      weakestPass: result.weakestPass,
      untested: result.untested,
      reviewPassed: result.reviewPassed,
      confirmationCorrect: result.confirmation.correct,
      confirmationProbability: result.confirmation.probability
    };
  },
  // 最弱档通过后即进入独立确认，确认成功。
  fadeWeakest() {
    const result = runFade(fadeReady([.25, .75], 2), [3, 3], 3);
    return {
      explorationBlocks: result.exploration.length,
      confirmationTier: result.confirmation.tierIndex,
      untested: result.untested,
      reviewPassed: result.reviewPassed
    };
  },
  // 无通过档：直接结束，不产生确认块。
  fadeNoPass() {
    const result = runFade(fadeReady(fadeRatios, 2), [2, 2], null);
    return {
      explorationBlocks: result.exploration.length,
      weakestPass: result.weakestPass,
      hasConfirmation: Boolean(result.confirmation),
      reviewPassed: result.reviewPassed
    };
  },
  // 共用目标 RMS 不超原目标；缩放后各档每声道峰值不超原上限、两路等 RMS。
  fadeMatch() {
    const prepared = fadeReady();
    const peakLimit = .96;
    const checks = prepared.tiers.map(tier => {
      const peakA = Math.max(...tier.tracks.A.map(track => Math.max(...track))),
        peakB = Math.max(...tier.tracks.B.map(track => Math.max(...track)));
      return {
        ratio: tier.ratio,
        rmsA: measure(tier.tracks.A).rms,
        rmsB: measure(tier.tracks.B).rms,
        peakA, peakB,
        withinLimit: peakA <= peakLimit && peakB <= peakLimit
      };
    });
    return { target: prepared.target, targetBelowOriginal: prepared.target <= .12, checks };
  },
  // 任一候选档静音不能匹配：拒绝开场（一路有声、一路全静音，混合档仍含静音）。
  fadeReject() {
    const silent = { rate: a.rate, channels: [new Float32Array(a.channels[0].length)] };
    try {
      prepareFade(silent, b, { start: 0, end: 1, ratios: fadeRatios, budget: 2 });
      return { rejected: false };
    } catch (error) {
      return { rejected: true, reason: error.message };
    }
  }
};
