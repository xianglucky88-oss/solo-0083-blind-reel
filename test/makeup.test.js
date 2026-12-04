import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample } from '../room/sample.js';
import { prepare } from '../listening/prepare.js';
import { openSession } from '../listening/session.js';
import { openMakeupSession } from '../listening/makeup.js';
import { tailWithAbstentions } from '../listening/chance.js';
import { combinations } from '../listening/combinations.js';
import { createMakeupReel } from '../room/reel.js';
import { runMakeupAcceptance } from '../tools/makeup-check.js';

const [toneA, toneB] = sample();
const prepared = prepare(toneA, toneB, { start: 0.25, end: 2 });
const fixedOrder = n => n - 1; // balanced(4) 的 Fisher–Yates 全部自换 => A,A,B,B

test('需求四轮验收脚本（含迟来请求/书签接续/弃答/1/6）全部通过', async () => {
  const report = await runMakeupAcceptance();
  assert.equal(report.ok, true, report.fatal?.message ?? report.checks.filter(c => !c.ok).map(c => c.label).join('; '));
  assert.equal(report.summary.correct, 3);
  assert.equal(report.summary.probability, 1 / 6);
  assert.deepEqual(report.summary.rows.map(r => r.answer), ['A', '弃答', 'B', 'B']);
});

test('补听概率：验收数据给出 1/6，弃答轮仍占平衡名额', () => {
  const p = tailWithAbstentions(['A', null, 'B', 'B'], 2, 3);
  assert.ok(Math.abs(p - 1 / 6) < 1e-12);
});

test('补听概率与暴力枚举一致（含弃答分布）', () => {
  const guesses = ['A', 'B', null, 'A', 'B', null]; // N=6, PA=3
  const score = 4;
  let favorable = 0, total = 0;
  for (let mask = 0; mask < 1 << 6; mask++) {
    const assignment = Array.from({ length: 6 }, (_, i) => (mask >> i) & 1 ? 'A' : 'B');
    if (assignment.filter(x => x === 'A').length !== 3) continue;
    total++;
    let hits = 0;
    guesses.forEach((g, i) => { if (g && g === assignment[i]) hits++; });
    if (hits >= score) favorable++;
  }
  const expected = favorable / total;
  const actual = tailWithAbstentions(guesses, 3, score);
  assert.ok(Math.abs(actual - expected) < 1e-12, { actual, expected });
  assert.equal(total, combinations(6, 3));
});

test('全弃答收据概率为 null，由界面显示无有效判断', () => {
  const s = openMakeupSession(prepared, 4, fixedOrder);
  for (let i = 0; i < 4; i++) s.defer(0);
  assert.equal(s.status().pass, 2);
  for (let i = 0; i < 4; i++) s.abandon();
  assert.equal(s.status().phase, 'revealed');
  const r = s.result();
  assert.equal(r.correct, 0);
  assert.equal(r.judged, 0);
  assert.equal(r.abstained, 4);
  assert.equal(r.probability, null);
  assert.deepEqual(r.rounds.map(x => x.guess), [null, null, null, null]);
});

test('搁置前取得的 X 资格在补听时仍有效', () => {
  const s = openMakeupSession(prepared, 4, fixedOrder);
  s.noteXOutput(); s.submit('A');           // 第1轮首遍答 A
  s.noteXOutput(); s.defer(5000);           // 第2轮听过 X 后搁置
  s.noteXOutput(); s.submit('B');           // 第3轮
  s.noteXOutput(); s.submit('B');           // 第4轮
  const st = s.status();
  assert.equal(st.pass, 2);
  assert.equal(st.round, 2);
  assert.equal(st.canAnswer, true);         // 资格跨遍保留
  assert.equal(st.rounds[1].bookmark, 5000);
  s.submit('A');                            // 补听直接作答，无需重新播 X
  const r = s.result();
  assert.equal(r.correct, 4);
  assert.ok(Math.abs(r.probability - 1 / 6) < 1e-12);
  assert.equal(r.rounds[1].replayed, true);
});

test('X 未实际输出时作答被拒且轮位不前进', () => {
  const s = openMakeupSession(prepared, 4, fixedOrder);
  assert.throws(() => s.submit('A'), /X/);
  assert.throws(() => s.submit('C'), /A 或 B/);
  assert.equal(s.status().round, 1);
  assert.equal(s.status().phase, 'listening');
  // 只有 A/B 试听不会给 X 资格（noteXOutput 才是 X 输出事件）
  assert.equal(s.status().canAnswer, false);
});

test('首遍全部作答则不进入补听，直接揭晓', () => {
  const s = openMakeupSession(prepared, 4, fixedOrder);
  for (const g of ['A', 'A', 'B', 'B']) { s.noteXOutput(); s.submit(g); }
  assert.equal(s.status().phase, 'revealed');
  assert.equal(s.status().pass, 1);
  const r = s.result();
  assert.equal(r.correct, 4);
  assert.equal(r.abstained, 0);
  assert.throws(() => s.submit('A'), /交卷/);
});

test('普通听测路径保持原语义：顺序固定、逐轮锁定、1/6', () => {
  const s = openSession(prepared, 4, fixedOrder);
  assert.equal(s.status().mode, 'normal');
  assert.equal(s.status().answered, 0);
  for (const g of ['A', 'A', 'B', 'B']) s.submit(g);
  const r = s.result();
  assert.equal(r.mode, undefined);
  assert.equal(r.correct, 4);
  assert.ok(Math.abs(r.probability - 1 / 6) < 1e-12);
  assert.throws(() => { const t = openSession(prepared, 4, fixedOrder); t.result(); }, /才能揭晓/);
});

test('Reel：离开轮位后才成功返回的陈旧启动不能取得资格或改位置', async () => {
  const s = openMakeupSession(prepared, 4, fixedOrder);
  let resolveReady;
  const handle = {
    ready: new Promise(res => { resolveReady = res; }),
    cancel() { this.cancelled = true; },
    position: () => 1234
  };
  const player = {
    pos: 0,
    position() { return this.pos; },
    stop() { this.pos = 0; },
    request() { return handle; }
  };
  const reel = createMakeupReel({ session: s, player, rate: prepared.rate });
  const pending = reel.listen('X');         // 第1轮 X 启动悬而未决
  reel.defer();                              // 未输出即搁置（书签取播放器位置 0），进入第2轮
  assert.equal(s.status().round, 2);
  // 陈旧启动“晚到且看似成功”
  resolveReady();
  const outcome = await pending;
  assert.equal(outcome.stale, true);
  assert.equal(s.status().rounds[0].qualified, false);
  assert.equal(s.status().rounds[1].qualified, false);
});
