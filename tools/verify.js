// 无第三方依赖的精确性自检：npm run verify
// 用暴力枚举交叉核对 DP 计数、抽样权重、规划选择、会话收据与锁定规则。
import {
  normalizeRule, hitDistribution, tailCounts, enumerateLegal, drawCappedSequence, legalSequenceCount
} from '../listening/run-rules.js';
import { planSession } from '../listening/planner.js';
import { cyclicAnswers } from '../listening/answers.js';
import { openSession } from '../listening/session.js';
import { sample } from '../room/sample.js';
import { prepare } from '../listening/prepare.js';

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) { console.log(`  ok  ${name}`); }
  else { failures++; console.error(`FAIL  ${name} ${detail}`); }
}
function eq(name, actual, expected) { check(name, actual === expected, `expected ${expected}, got ${actual}`); }

function bruteDistribution(sequences, answer) {
  const dist = new Array(answer.length + 1).fill(0n);
  for (const seq of sequences) {
    let hits = 0;
    for (let i = 0; i < answer.length; i++) if (seq[i] === answer[i]) hits++;
    dist[hits] += 1n;
  }
  return dist;
}

console.log('1) DP 命中分布 vs 暴力枚举（全部 n≤8 的答案串，n=10 抽测）');
for (const n of [2, 4, 6, 8]) {
  for (let L = 1; L <= n; L++) {
    const seqs = enumerateLegal(n, L);
    check(`n=${n} L=${L} 总数>0`, seqs.length > 0);
    eq(`n=${n} L=${L} legalSequenceCount`, legalSequenceCount(n, L).toString(), String(seqs.length));
    const patterns = [];
    const total = 2 ** n;
    for (let mask = 0; mask < total; mask++) {
      patterns.push(Array.from({ length: n }, (_, i) => ((mask >> i) & 1) ? 'A' : 'B').join(''));
    }
    for (const p of patterns) {
      const answer = p.split('');
      const { distribution, total: dpTotal } = hitDistribution(n, L, answer);
      const brute = bruteDistribution(seqs, answer);
      let same = dpTotal === BigInt(seqs.length);
      for (let k = 0; k <= n; k++) if (distribution[k] !== brute[k]) same = false;
      if (!same) { check(`分布一致 n=${n} L=${L} ans=${p}`, false, JSON.stringify({ dp: distribution.map(String), brute: brute.map(String) })); }
    }
  }
}
for (const n of [10]) {
  for (const L of [1, 2, 3, 5, 10]) {
    const seqs = enumerateLegal(n, L);
    for (const p of ['ABABABABAB', 'AABBAABBAA', 'AAAAABBBBB', 'ABBAABBAAB', 'B' .repeat(n)]) {
      const answer = cyclicAnswers(p, n);
      const { distribution } = hitDistribution(n, L, answer);
      const brute = bruteDistribution(seqs, answer);
      let same = true;
      for (let k = 0; k <= n; k++) if (distribution[k] !== brute[k]) same = false;
      check(`n=${n} L=${L} ans=${p.slice(0, 10)} 分布一致`, same);
    }
  }
}
check('全部 n≤8 全答案串交叉核对无失败', failures === 0);

console.log('2) 题设样例：n=4 L=1');
{
  const seqs = enumerateLegal(4, 1);
  eq('合法轮序恰为 ABAB/BABA', JSON.stringify(seqs), JSON.stringify(['ABAB', 'BABA']));
  const alt = hitDistribution(4, 1, ['A', 'B', 'A', 'B']);
  eq('交替答 T(4)=1/2', (() => { const t = tailCounts(alt.distribution, 4); return `${t.favorable}/${t.total}`; })(), '1/2');
  const pair = hitDistribution(4, 1, ['A', 'A', 'B', 'B']);
  eq('AABB 分布集中在 2 命中', pair.distribution[2].toString(), '2');
  const t2 = tailCounts(pair.distribution, 2);
  eq('AABB 的 T(2)=1（一定只对两个）', `${t2.favorable}/${t2.total}`, '2/2');
}

console.log('3) 无解设置校验');
for (const [args, label] of [[[3, 1], '奇数轮数'], [[4, 0], '上限 0'], [[4, -1], '负上限'], [[4, 1.5], '小数上限'], [[0, 1], '零轮数'], [[4, 'x'], '非数字']]) {
  let threw = false;
  try { normalizeRule(...args); } catch { threw = true; }
  check(`拦截 ${label}`, threw);
}

console.log('4) 抽样：确定性取首个可行符号 = 枚举字典序最小');
for (const [n, L, expect] of [[4, 1, 'ABAB'], [6, 2, 'AABABB'], [8, 1, 'ABABABAB'], [6, 3, 'AAABBB']]) {
  const drawn = drawCappedSequence(n, L, () => 0).join('');
  eq(`draw first n=${n} L=${L}`, drawn, expect);
  eq(`与 enumerateLegal[0] 一致 n=${n} L=${L}`, drawn, enumerateLegal(n, L)[0]);
  check('抽得序列合法', enumerateLegal(n, L).includes(drawn));
}

console.log('5) 抽样均匀性（确定性种子 PRNG，频率宽松断言）');
{
  let seed = 123456789;
  const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const counts = new Map();
  const N = 40000;
  for (let i = 0; i < N; i++) {
    const s = drawCappedSequence(8, 2, bound => Math.floor(rng() * bound)).join('');
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  const legal = enumerateLegal(8, 2);
  eq('n=8 L=2 合法总数 34', legal.length, 34);
  eq('所有合法序列都被抽到', counts.size, legal.length);
  const freq = [...counts.values()];
  const min = Math.min(...freq), max = Math.max(...freq), mean = N / legal.length;
  check(`频率无明显偏斜（min=${min} max=${max} mean=${mean.toFixed(0)}）`, min > mean * 0.7 && max < mean * 1.3);
  const c1 = new Map();
  for (let i = 0; i < 20000; i++) {
    const s = drawCappedSequence(6, 1, bound => Math.floor(rng() * bound)).join('');
    c1.set(s, (c1.get(s) ?? 0) + 1);
  }
  eq('L=1 仅 ABABAB/BABABA', JSON.stringify([...c1.keys()].sort()), JSON.stringify(['ABABAB', 'BABABA']));
  for (const v of c1.values()) check(`L=1 频率接近一半 (${v})`, Math.abs(v - 10000) < 600);
}

console.log('6) 规划器选择规则（对照暴力计算）');
{
  const r = planSession({ pattern: 'AB', counts: [4, 8, 12], maxRuns: [1, 2, 3], target: 0.05 });
  eq('默认 AB/q=.05 推荐 8 轮', r.recommendation.count, 8);
  eq('同轮数取最宽松 L=3', r.recommendation.maxRun, 3);
  eq('至少答对 8 轮', r.recommendation.requiredCorrect, 8);
  eq('推荐尾概率 1/62', `${r.recommendation.requiredTail.favorable}/${r.recommendation.requiredTail.total}`, '1/62');

  const none = planSession({ pattern: 'AABB', candidates: [{ count: 4, maxRun: 1 }], target: 0.05 });
  eq('AABB/4/L1/q.05 无推荐', none.recommendation, null);
  check('无可行档有明确说明', /没有可行档/.test(none.message));

  const loose = planSession({ pattern: 'ABAB', candidates: [{ count: 4, maxRun: 1 }, { count: 4, maxRun: 2 }, { count: 4, maxRun: 4 }], target: 0.5 });
  // n=4: L=1 时 ABAB 答法成绩 4/0，T(4)=1/2 达标，required=4；L=2/4 宇宙 6 条，答案本身合法 → T(4)=1/6 ≤ .5，required=4；同 n 取 L=4
  eq('同轮数优先宽松上限 L=4', loose.recommendation.maxRun, 4);
  eq('该档至少答对 4', loose.recommendation.requiredCorrect, 4);

  const odd = planSession({ pattern: 'AB', counts: [3, 5], maxRuns: [1], target: 0.1 });
  eq('奇数候选全部非法 → 无推荐', odd.recommendation, null);
  check('非法档位逐行记录原因', odd.rows.every(r => !r.legal && /偶数/.test(r.error)));

  let badTarget = false;
  try { planSession({ pattern: 'AB', counts: [4], maxRuns: [1], target: 1.5 }); } catch { badTarget = true; }
  check('目标概率越界抛出', badTarget);
  let badPattern = false;
  try { planSession({ pattern: 'ABA C', counts: [4], maxRuns: [1], target: .1 }); } catch { badPattern = true; }
  check('非法答案串抛出', badPattern);
}

console.log('7) 会话端到端：规则冻结、收据一致、交卷后锁定');
{
  const prepared = prepare(sample()[0], sample()[1], { start: .25, end: 2 });
  const s = openSession(prepared, 4, { mode: 'run-cap', maxRun: 1, random: () => 0 });
  eq('开场状态 listening', s.status().phase, 'listening');
  eq('状态携带冻结规则', s.status().rule.mode + '/' + s.status().rule.maxRun, 'run-cap/1');
  s.submit('A'); s.submit('A'); s.submit('B');
  eq('作答 3 轮后仍活跃', s.status().phase, 'listening');
  s.submit('B');
  eq('四轮后揭晓', s.status().phase, 'revealed');
  let locked = false;
  try { s.submit('A'); } catch (e) { locked = /已交卷/.test(e.message); }
  check('交卷后禁止继续作答', locked);
  const doc = s.result();
  eq('收据模式', doc.mode, 'run-cap');
  eq('收据规则上限', doc.rule.maxRun, 1);
  eq('收据精确尾 2/2', `${doc.tail.favorable}/${doc.tail.total}`, '2/2');
  eq('AABB 实际命中 2', doc.correct, 2);
  // 与独立模块同规则同答案的结算一致
  const ans = doc.rounds.map(r => r.guess);
  const { distribution } = hitDistribution(4, 1, ans);
  const t = tailCounts(distribution, doc.correct);
  eq('收据概率与独立 DP 一致', `${doc.tail.favorable}/${doc.tail.total}`, `${t.favorable}/${t.total}`);
  const clone = s.result();
  clone.correct = 999;
  eq('result() 返回副本不污染内部', s.result().correct, 2);
  let early = false;
  const s2 = openSession(prepared, 4, { mode: 'run-cap', maxRun: 2 });
  try { s2.result(); } catch { early = true; }
  check('未交卷不能揭晓', early);
}

console.log('8) 旧平衡模式回归');
{
  const prepared = prepare(sample()[0], sample()[1], { start: .25, end: 2 });
  const s = openSession(prepared, 4, n => n - 1); // 旧签名：确定性自交换 → AABB
  ['A', 'A', 'B', 'B'].forEach(g => s.submit(g));
  const doc = s.result();
  eq('旧模式 order 仍为 AABB', doc.rounds.map(r => r.identity).join(''), 'AABB');
  eq('旧模式 4 命中', doc.correct, 4);
  eq('旧模式尾概率 1/6', doc.probability, 1 / 6);
  eq('旧模式收据 tail 1/6', `${doc.tail.favorable}/${doc.tail.total}`, '1/6');
  eq('旧模式规则标记', doc.rule.mode, 'balance');
}

if (failures) { console.error(`\n${failures} 项检查失败`); process.exit(1); }
console.log('\n全部自检通过 ✔');
