// 校验轮模式的零依赖规则自检：node tools/check-validation.js
// 覆盖插入位置组合的完备性与等概率、四轨电平统一、会话路由/盲态/闸门/概率口径。
import assert from 'node:assert/strict';
import {
  validationPositionCombos, chooseValidationPositions, createPlan
} from '../listening/layout.js';
import { prepare, prepareExam } from '../listening/prepare.js';
import { openSession } from '../listening/session.js';
import { tail } from '../listening/chance.js';
import { measure } from '../listening/measure.js';
import { TRIAL_COUNTS } from '../listening/policy.js';
import { sample } from '../room/sample.js';
import { controlSample } from '../room/control-tone.js';

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('ok -', name); };

function bruteCombos(F, V) {
  const T = F + V, out = [];
  const comb = (start, left, acc) => {
    if (left === 0) { out.push([...acc]); return; }
    for (let p = start; p <= T - 1; p++) { acc.push(p); comb(p + 1, left - 1, acc); acc.pop(); }
  };
  comb(2, V, []);
  return out.filter(c => c[0] >= 2 && c[c.length - 1] <= T - 1 &&
    c.every((p, i) => i === 0 || p - c[i - 1] >= 3));
}

for (const F of TRIAL_COUNTS) for (const V of [2, 4]) {
  check(`combos F=${F} V=${V} match brute force and constraints`, () => {
    const got = validationPositionCombos(F, V);
    assert.deepEqual(got, bruteCombos(F, V));
    for (const c of got) {
      assert.equal(c.length, V);
      assert.ok(c[0] >= 2);
      assert.ok(c[V - 1] <= F + V - 1);
      for (let i = 1; i < V; i++) assert.ok(c[i] - c[i - 1] >= 3);
    }
  });
}
check('F=4,V=2 exactly one combo [2,5]', () => assert.deepEqual(validationPositionCombos(4, 2), [[2, 5]]));
check('F=8,V=4 exactly one combo [2,5,8,11]', () => assert.deepEqual(validationPositionCombos(8, 4), [[2, 5, 8, 11]]));
check('F=4,V=4 infeasible and picker throws with reselect hint', () => {
  assert.equal(validationPositionCombos(4, 4).length, 0);
  assert.throws(() => chooseValidationPositions(4, 4, () => 0), /排不下|重选/);
});
check('invalid counts rejected', () => {
  assert.throws(() => validationPositionCombos(6, 2), /偶数场次规格/);
  assert.throws(() => validationPositionCombos(4, 3), /只能是 2 或 4/);
});

function mulberry32(seed) {
  return function () {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
check('uniform picks over all legal combos (F=12,V=4)', () => {
  const F = 12, V = 4, combos = validationPositionCombos(F, V);
  const rng = mulberry32(20261204);
  const random = bound => Math.floor(rng() * bound);
  const counts = new Map(combos.map(c => [c.join(','), 0]));
  const N = 200000;
  for (let i = 0; i < N; i++) {
    const c = chooseValidationPositions(F, V, random);
    counts.set(c.join(','), counts.get(c.join(',')) + 1);
  }
  const expected = N / combos.length;
  for (const [key, n] of counts) {
    assert.ok(n > expected * 0.7, `combo ${key} underrepresented: ${n} vs ${expected}`);
    assert.ok(n < expected * 1.3, `combo ${key} overrepresented: ${n} vs ${expected}`);
  }
});
check('crypto-backed default pick returns a legal combo', () => {
  const c = chooseValidationPositions(24, 4);
  assert.ok(validationPositionCombos(24, 4).some(x => JSON.stringify(x) === JSON.stringify(c)));
});

check('createPlan invariants over 200 crypto plans', () => {
  for (let trial = 0; trial < 200; trial++) {
    const F = TRIAL_COUNTS[trial % TRIAL_COUNTS.length];
    const V = trial % 2 === 0 ? 2 : 4;
    const plan = createPlan(F, V);
    assert.equal(plan.length, F + V);
    const vRounds = plan.filter(r => r.kind === 'validation');
    const fRounds = plan.filter(r => r.kind === 'formal');
    assert.equal(vRounds.length, V);
    assert.equal(fRounds.length, F);
    assert.equal(plan[0].kind, 'formal');
    assert.equal(plan[plan.length - 1].kind, 'formal');
    const positions = vRounds.map(r => r.position);
    assert.deepEqual(positions, [...positions].sort((x, y) => x - y));
    for (let i = 1; i < positions.length; i++) assert.ok(positions[i] - positions[i - 1] >= 3);
    for (const [rounds, n] of [[fRounds, F], [vRounds, V]]) {
      assert.deepEqual(rounds.map(r => r.identity).sort(), [...'A'.repeat(n / 2), ...'B'.repeat(n / 2)]);
      rounds.forEach((r, i) => assert.equal(r.index, i + 1));
    }
    assert.deepEqual(plan.map(r => r.position), plan.map((_, i) => i + 1));
  }
});
check('formal-only plan matches legacy balanced shape', () => {
  const plan = createPlan(4, 0, n => n - 1);
  assert.deepEqual(plan.map(r => r.identity), ['A', 'A', 'B', 'B']);
  assert.ok(plan.every(r => r.kind === 'formal' && r.index === r.position));
});

check('demo exam: four segments equal pooled RMS at shared target, peaks bounded', () => {
  const prepared = prepareExam({
    formal: { pair: sample(), settings: { start: 0.25, end: 2 } },
    validation: { pair: controlSample(), startSeconds: 0 }
  });
  assert.equal(prepared.rate, 24000);
  assert.equal(prepared.channels, 1);
  const nF = prepared.formal.segment.end - prepared.formal.segment.start;
  const nV = prepared.validation.segment.end - prepared.validation.segment.start;
  assert.equal(nF, nV);
  assert.equal(prepared.target, 0.12);
  for (const group of ['formal', 'validation']) for (const key of ['A', 'B']) {
    const m = measure(prepared[group].tracks[key]);
    assert.ok(Math.abs(m.rms - prepared.target) < 1e-9, `${group}.${key} rms ${m.rms}`);
    assert.ok(m.peak <= 0.96 + 1e-12);
  }
  assert.ok(prepared.formal.applied.A > 0 && prepared.validation.applied.B > 0);
});

check('stereo four-clips with independent starts still match pooled RMS', () => {
  const rate = 48000, N = 20000;
  const mk = (seed, offset = 0) => ({
    rate, channels: [
      Float32Array.from({ length: rate * 2 }, (_, i) => 0.3 * Math.sin(2 * Math.PI * (200 + seed * 37) * i / rate) + offset),
      Float32Array.from({ length: rate * 2 }, (_, i) => 0.2 * Math.cos(2 * Math.PI * (150 + seed * 23) * i / rate) + offset)
    ]
  });
  const prepared = prepareExam({
    formal: { pair: [mk(1, 0.05), mk(2, -0.04)], settings: { start: 0.1, end: 0.1 + N / rate } },
    validation: { pair: [mk(3, 0.02), mk(4, -0.01)], startSeconds: 0.5 }
  });
  assert.equal(prepared.channels, 2);
  assert.equal(prepared.formal.segment.end - prepared.formal.segment.start, N);
  assert.equal(prepared.validation.segment.end - prepared.validation.segment.start, N);
  assert.equal(prepared.validation.segment.start, Math.round(0.5 * rate));
  for (const group of ['formal', 'validation']) for (const key of ['A', 'B']) {
    const m = measure(prepared[group].tracks[key]);
    assert.ok(Math.abs(m.rms - prepared.target) < 1e-9);
    assert.ok(m.peak <= 0.96 + 1e-12);
    for (const ch of prepared[group].tracks[key]) {
      const mean = ch.reduce((s, x) => s + x, 0) / ch.length;
      assert.ok(Math.abs(mean) < 1e-6, `dc removed mean=${mean}`);
    }
  }
});

check('peak ceiling binds and lowers the shared target for all four', () => {
  const rate = 8000;
  const impulseWave = () => ({ rate, channels: [new Float32Array(rate), new Float32Array(rate)] });
  const wa = impulseWave(); wa.channels[0][1234] = 1; wa.channels[1][1234] = 1;
  const wb = impulseWave(); wb.channels[0][567] = 1; wb.channels[1][567] = 1;
  const wc = impulseWave(); wc.channels[0][4321] = 1; wc.channels[1][4321] = 1;
  const wd = impulseWave(); wd.channels[0][888] = 1; wd.channels[1][888] = 1;
  const prepared = prepareExam({
    formal: { pair: [wa, wb], settings: { start: 0, end: 1 } },
    validation: { pair: [wc, wd], startSeconds: 0 }
  });
  const measured = [
    prepared.formal.measured.A, prepared.formal.measured.B,
    prepared.validation.measured.A, prepared.validation.measured.B
  ];
  const expectedTarget = Math.min(0.12, ...measured.map(m => 0.96 * m.rms / m.peak));
  assert.ok(prepared.target < 0.12);
  assert.ok(Math.abs(prepared.target - expectedTarget) < 1e-15);
  for (const group of ['formal', 'validation']) for (const key of ['A', 'B']) {
    const m = measure(prepared[group].tracks[key]);
    assert.ok(Math.abs(m.rms - prepared.target) < 1e-6 * prepared.target);
    assert.ok(m.peak <= 0.96 + 1e-6);
    assert.ok(Math.abs(m.peak - 0.96) < 1e-6);
  }
});

check('setup mismatches are rejected before opening', () => {
  const mono24 = () => ({ rate: 24000, channels: [new Float32Array(24000)] });
  const stereo44 = () => ({ rate: 44100, channels: [new Float32Array(44100), new Float32Array(44100)] });
  assert.throws(() => prepareExam({
    formal: { pair: [mono24(), mono24()], settings: { start: 0, end: 1 } },
    validation: { pair: [stereo44(), stereo44()], startSeconds: 0 }
  }), /相同的采样率和声道数/);
  const long = () => ({ rate: 24000, channels: [new Float32Array(24000 * 4).fill(0.3)] });
  assert.throws(() => prepareExam({
    formal: { pair: [long(), long()], settings: { start: 0, end: 1 } },
    validation: { pair: [long(), long()], startSeconds: 3.5 }
  }), /起点超出对照素材共同长度|重选校验起点/);
  const silent = () => ({ rate: 24000, channels: [new Float32Array(24000)] });
  assert.throws(() => prepareExam({
    formal: { pair: [sample()[0], sample()[1]], settings: { start: 0, end: 1 } },
    validation: { pair: [silent(), silent()], startSeconds: 0 }
  }), /静音/);
});

check('formal-only prepare path is unchanged API', () => {
  const p = prepare(sample()[0], sample()[1], { start: .25, end: 2 });
  assert.ok(p.rate === 24000 && p.segment.start === 6000 && p.segment.end === 48000);
  assert.ok(p.tracks.A && p.tracks.B && p.applied.A > 0 && p.applied.B > 0 && p.applied.target === 0.12);
});

check('mixed session routes A/B/X to the current round group and stays kind-blind', () => {
  const prepared = prepareExam({
    formal: { pair: sample(), settings: { start: .25, end: 2 } },
    validation: { pair: controlSample(), startSeconds: 0 }
  });
  const rng = n => n - 1;
  const plan = createPlan(4, 2, rng);
  const session = openSession(prepared, { formal: 4, validation: 2, minimum: 2 }, rng);
  assert.deepEqual(session.status(), { count: 6, answered: 0, phase: 'listening' });
  assert.equal(session.audio('X'), prepared.formal.tracks.A);
  assert.equal(session.audio('A'), prepared.formal.tracks.A);
  assert.equal(session.audio('B'), prepared.formal.tracks.B);
  session.submit(plan[0].identity);
  assert.equal(session.status().answered, 1);
  assert.equal(session.audio('X'), prepared.validation.tracks.A);
  assert.equal(session.audio('A'), prepared.validation.tracks.A);
  assert.equal(session.audio('B'), prepared.validation.tracks.B);
  assert.throws(() => session.audio('C'), /未知试听源/);
  assert.throws(() => session.result(), /所有轮次作答后才能揭晓/);
});

check('pass gate receipt: both groups listed, formal probability uses formal-only caliber', () => {
  const prepared = prepareExam({
    formal: { pair: sample(), settings: { start: .25, end: 2 } },
    validation: { pair: controlSample(), startSeconds: 0 }
  });
  const rng = n => n - 1;
  const plan = createPlan(4, 2, rng);
  const session = openSession(prepared, { formal: 4, validation: 2, minimum: 2 }, rng);
  plan.forEach(r => session.submit(r.identity));
  assert.equal(session.status().phase, 'revealed');
  const r = session.result();
  assert.equal(r.mode, 'validation');
  assert.equal(r.validationPassed, true);
  assert.equal(r.validationCorrect, 2);
  assert.equal(r.formalCorrect, 4);
  const expectP = tail(4, r.formal.rows.filter(x => x.guess === 'A').length, 2, r.formal.correct);
  assert.ok(Math.abs(r.probability - expectP) < 1e-15);
  assert.ok(Math.abs(r.probability - 1 / 6) < 1e-15);
  assert.equal(r.probability, r.formal.probability);
  assert.equal(r.rounds.length, 6);
  assert.deepEqual(r.validationPositions, [2, 5]);
  assert.throws(() => session.submit('A'), /听测已交卷/);
});

check('failed gate: receipt keeps both groups, probability withheld, clone isolated', () => {
  const prepared = prepareExam({
    formal: { pair: sample(), settings: { start: .25, end: 2 } },
    validation: { pair: controlSample(), startSeconds: 0 }
  });
  const rng = n => n - 1;
  const session = openSession(prepared, { formal: 4, validation: 2, minimum: 2 }, rng);
  for (let i = 0; i < 6; i++) session.submit('A');
  const r1 = session.result();
  assert.equal(r1.validationPassed, false);
  assert.equal(r1.validationCorrect, 1);
  assert.equal(r1.minimumValidationCorrect, 2);
  assert.equal(r1.probability, null);
  assert.equal(r1.formal.probability, null);
  assert.equal(r1.formal.correct, 2);
  assert.equal(r1.validation.rows.length, 2);
  assert.equal(r1.formal.rows.length, 4);
  assert.ok(JSON.stringify(r1).includes('"kind":"validation"'));
  r1.validation.rows[0].correct = !r1.validation.rows[0].correct;
  r1.probability = 0.999;
  const r2 = session.result();
  assert.equal(r2.validationCorrect, 1);
  assert.equal(r2.probability, null);
});

check('minimum=1 with one validation hit passes and restores probability', () => {
  const prepared = prepareExam({
    formal: { pair: sample(), settings: { start: .25, end: 2 } },
    validation: { pair: controlSample(), startSeconds: 0 }
  });
  const rng = n => n - 1;
  const session = openSession(prepared, { formal: 4, validation: 2, minimum: 1 }, rng);
  for (let i = 0; i < 6; i++) session.submit('A');
  const r = session.result();
  assert.equal(r.validationPassed, true);
  assert.equal(r.validationCorrect, 1);
  assert.notEqual(r.probability, null);
});

check('4 validation rounds gate accounting (F=8 deterministic layout)', () => {
  const prepared = prepareExam({
    formal: { pair: sample(), settings: { start: .25, end: 2 } },
    validation: { pair: controlSample(), startSeconds: 0 }
  });
  const rng = n => n - 1;
  const plan = createPlan(8, 4, rng);
  assert.deepEqual(plan.filter(r => r.kind === 'validation').map(r => r.position), [2, 5, 8, 11]);
  const session = openSession(prepared, { formal: 8, validation: 4, minimum: 4 }, rng);
  for (let i = 0; i < 12; i++) session.submit('A');
  const r = session.result();
  assert.equal(r.count, 12);
  assert.equal(r.validationCorrect, 2);
  assert.equal(r.validationPassed, false);
  assert.equal(r.probability, null);
  assert.equal(r.formalCorrect, 4);
});

check('invalid session specs rejected at opening', () => {
  const p = prepare(sample()[0], sample()[1], { start: 0, end: 1 });
  assert.throws(() => openSession(p, 6), /偶数场次规格/);
  assert.throws(() => openSession(p, { formal: 4, validation: 3 }), /只能是 2 或 4/);
  assert.throws(() => openSession(p, { formal: 4, validation: 2, minimum: 3 }), /最低命中/);
  assert.throws(() => openSession(p, { formal: 4, validation: 4 }), /排不下/);
});

check('numeric spec keeps exact legacy receipt row shape', () => {
  const p = prepare(sample()[0], sample()[1], { start: .25, end: 2 });
  const s = openSession(p, 4, n => n - 1);
  ['A', 'A', 'B', 'B'].forEach(g => s.submit(g));
  const r = s.result();
  assert.deepEqual(Object.keys(r).sort(), ['correct', 'count', 'match', 'probability', 'rounds'].sort());
  assert.deepEqual(Object.keys(r.rounds[0]).sort(), ['correct', 'guess', 'identity', 'round'].sort());
  assert.equal(r.probability, 1 / 6);
});

console.log(`\nALL ${passed} ASSERTION GROUPS PASSED`);
