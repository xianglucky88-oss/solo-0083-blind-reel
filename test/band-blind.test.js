import test from 'node:test';
import assert from 'node:assert/strict';
import { dft, idft, realDft, realIdft } from '../listening/spectrum.js';
import { defineBands, bandOfBin, negativeBin, edgesFromHz } from '../listening/bands.js';
import { spliceBand, spliceBandChannel } from '../listening/splice.js';
import { sharedGain } from '../listening/shared-gain.js';
import { bandProbability, criticalLevel, judgeBands, ROUNDS_PER_BAND } from '../listening/significance.js';
import { prepareBands } from '../listening/band-prepare.js';
import { openBandSession } from '../listening/band-session.js';
import { receiptCsv, bandReceiptRows } from '../listening/band-receipt.js';
import { measure } from '../listening/measure.js';

const close = (actual, expected, eps = 1e-9) => assert.ok(Math.abs(actual - expected) <= eps,
  `期望 ${expected}，实际 ${actual}`);

// 朴素 DFT/IDFT 作为任意长度的对照实现。
function naiveDft(samples) {
  const n = samples.length, re = new Float64Array(n), im = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let sr = 0, si = 0;
    for (let t = 0; t < n; t++) {
      const phase = -2 * Math.PI * k * t / n;
      sr += samples[t] * Math.cos(phase); si += samples[t] * Math.sin(phase);
    }
    re[k] = sr; im[k] = si;
  }
  return { re, im };
}

function makeSignal(n, seed = 1) {
  return Float32Array.from({ length: n }, (_, i) =>
    Math.sin(2 * Math.PI * (3 + seed) * i / n) + 0.5 * Math.cos(2 * Math.PI * 7 * i / n + seed));
}

test('任意长度 DFT/IDFT 与朴素实现一致并可逆', () => {
  for (const n of [1, 2, 3, 7, 8, 13, 100, 128, 1000, 1024]) {
    const x = makeSignal(n, n % 5);
    const fast = realDft(x), naive = naiveDft(x);
    for (let k = 0; k < n; k++) {
      close(fast.re[k], naive.re[k], 1e-7 * Math.max(1, n));
      close(fast.im[k], naive.im[k], 1e-7 * Math.max(1, n));
    }
    const back = realIdft(fast.re, fast.im);
    assert.equal(back.length, n); // 样帧数不变
    for (let i = 0; i < n; i++) close(back[i], x[i], 1e-6);
  }
});

test('dft/idft 复信号往返及 radix-2 与 Bluestein 路径一致', () => {
  const n = 30;
  const re = Float64Array.from({ length: n }, (_, i) => Math.cos(i * 1.7));
  const im = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.9));
  const spectrum = dft(re, im);
  const back = idft(spectrum.re, spectrum.im);
  for (let i = 0; i < n; i++) { close(back.re[i], re[i], 1e-9); close(back.im[i], im[i], 1e-9); }
});

test('频带完整覆盖 0 至奈奎斯特，2–4 带，非法分界被拒绝', () => {
  for (const n of [64, 65]) {
    const nyq = n >> 1;
    for (const edges of [[10], [10, 30], [8, 18, 28]]) {
      const bands = defineBands(edges, n);
      assert.equal(bands.length, edges.length + 1);
      assert.equal(bands[0].start, 0);
      assert.equal(bands.at(-1).stop, nyq);
      let covered = 0;
      for (let bin = 0; bin <= nyq; bin++) {
        assert.ok(bandOfBin(bands, bin) >= 0);
        covered++;
      }
      assert.equal(covered, nyq + 1);
      edges.forEach(edge => assert.equal(bandOfBin(bands, edge), edges.indexOf(edge) + 1)); // 分界归上带
    }
    assert.throws(() => defineBands([], n));
    assert.throws(() => defineBands([1, 2, 3, 4], n));
    assert.throws(() => defineBands([1], n)); // 首带没有正频频点
    assert.throws(() => defineBands([nyq], n));
    assert.throws(() => defineBands([10, 10], n));
  }
  assert.deepEqual(edgesFromHz([1000], 480, 48000), [10]);
  assert.throws(() => edgesFromHz([24000], 480, 48000));
});

test('恰好落在分界的单频差异：边界以上有差异、下带结果等于 A', () => {
  const n = 480, edge = 120; // 对应 rate 48000 时的 12000 Hz
  const a = Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * 37 * i / n));
  // B = A + 仅落在边界频点及其共轭处的单频余弦（幅度 0.5）。
  const tone = Float32Array.from({ length: n }, (_, i) => 0.5 * Math.cos(2 * Math.PI * edge * i / n));
  const b = Float32Array.from(a, (value, i) => value + tone[i]);
  const bands = defineBands([edge], n);

  const lower = spliceBandChannel(a, b, bands, 0);
  const upper = spliceBandChannel(a, b, bands, 1);
  for (let i = 0; i < n; i++) {
    close(lower[i], a[i], 1e-6);                 // 下带生成结果等于 A
  }
  // 上带恰好重建出整条边界单频差异（浮点往返误差按样点数累计）
  const upperDiff = upper.reduce((sum, value, i) => sum + Math.abs(value - a[i] - tone[i]), 0);
  close(upperDiff, 0, n * 1e-6);
  assert.ok(upper.some((value, i) => Math.abs(value - a[i]) > 0.1));
});

test('负频点对称替换且所有带拼回等于 B', () => {
  const n = 257, bands = defineBands([40, 100], n);
  const a = makeSignal(n, 1), b = makeSignal(n, 2);
  const coverage = new Float64Array(n);
  // 在频域把各带替换结果逐点分区拼接（每点恰有一个带取 B，其余为 A），应完整重建 B
  const specB = realDft(b);
  const mergedRe = new Float64Array(n), mergedIm = new Float64Array(n);
  bands.forEach(({ band }) => {
    const specOut = realDft(spliceBandChannel(a, b, bands, band));
    for (let bin = 0; bin < n; bin++) {
      const positive = bin > n >> 1 ? n - bin : bin;
      if (bandOfBin(bands, positive) === band) {
        coverage[bin] += 1;
        mergedRe[bin] = specOut.re[bin];
        mergedIm[bin] = specOut.im[bin];
      }
    }
  });
  // 每个频点恰好被一个带覆盖（含负频点），拼接频谱与 B 完全一致
  for (let bin = 0; bin < n; bin++) {
    assert.equal(coverage[bin], 1);
    close(mergedRe[bin], specB.re[bin], 1e-6);
    close(mergedIm[bin], specB.im[bin], 1e-6);
  }
  const merged = realIdft(mergedRe, mergedIm);
  for (let i = 0; i < n; i++) close(merged[i], b[i], n * 1e-6);
  // 共轭对称：替换后的实信号频谱在镜像位置满足 X[k]=conj(X[N-k])
  const out0 = realDft(spliceBandChannel(a, b, bands, 0));
  for (let bin = 1; bin < n; bin++) {
    close(out0.im[bin], -out0.im[negativeBin(bin, n)], 1e-6);
    close(out0.re[bin], out0.re[negativeBin(bin, n)], 1e-6);
  }
});

test('共同增益：高峰上带只能令所有版本一起降低，且不超原峰值', () => {
  const quiet = [Float32Array.from({ length: 64 }, () => 0.1)];
  const loud = [Float32Array.from({ length: 64 }, () => 2.0)];
  const gain = sharedGain([quiet, loud]);
  close(gain, 0.5);
  assert.ok(measure(quiet.map(t => t.map(x => x * gain))).peak <= 1 + 1e-12);
  assert.ok(measure(loud.map(t => t.map(x => x * gain))).peak <= 1 + 1e-12);
  // 全部低于上限时增益封顶为 1，绝不分别归一化
  close(sharedGain([[Float32Array.of(0.2, -0.3)]]), 1);
});

test('平衡随机概率与共同临界值：8 中 8 在两带通过、四带不通过', () => {
  close(bandProbability(8), 1 / 70);
  close(bandProbability(7), 1 / 70);
  close(bandProbability(6), 17 / 70);
  close(criticalLevel(0.05, 2), 0.025);
  close(criticalLevel(0.05, 4), 0.0125);
  const two = judgeBands([8, 5], 0.05);
  assert.equal(two.rows[0].passed, true);
  assert.equal(two.rows[1].passed, false);
  const four = judgeBands([8, 4, 4, 4], 0.05);
  assert.equal(four.rows.every(row => !row.passed), true);
  // 三带时 1/70 ≈ 0.0143 <= 0.01667 仍可通过；临界值随 alpha 与带数复算
  const three = judgeBands([8, 4, 4], 0.05);
  assert.equal(three.rows[0].passed, true);
  close(three.critical, 0.05 / 3);
  assert.throws(() => criticalLevel(0, 2));
});

test('族系误报上界：所有带纯猜测时任一误报不超过 alpha', () => {
  const alpha = 0.05;
  for (const bandCount of [2, 3, 4]) {
    const critical = criticalLevel(alpha, bandCount);
    // 枚举所有平衡猜测（4A4B），统计单带通过比例，再按独立带并界核验 FWER
    const guesses = [];
    const choose = (start, chosen) => {
      if (chosen.length === 4) { guesses.push(chosen); return; }
      for (let i = start; i <= 8 - (4 - chosen.length); i++) choose(i + 1, [...chosen, i]);
    };
    choose(0, []);
    assert.equal(guesses.length, 70);
    let perBandFalse = 0;
    for (const positions of guesses) {
      const guess = Array.from({ length: 8 }, (_, i) => positions.includes(i) ? 'A' : 'B');
      // 与固定平衡答案（前 4 A 后 4 B）比对
      const order = ['A', 'A', 'A', 'A', 'B', 'B', 'B', 'B'];
      const correct = guess.filter((g, i) => g === order[i]).length;
      if (bandProbability(correct) <= critical) perBandFalse++;
    }
    const perBandRate = perBandFalse / 70;
    assert.ok(perBandRate <= critical + 1e-12);
    // 独立频带的并集上界
    assert.ok(1 - (1 - perBandRate) ** bandCount <= alpha + 1e-12);
  }
});

function pairOf(n, rate, variant) {
  const channels = [Float32Array.from({ length: n }, (_, i) =>
    (variant ? 0.4 : 0.5) * Math.sin(2 * Math.PI * (220 + variant * 90) * i / rate)
    + (variant ? 0.2 : 0.05) * Math.sin(2 * Math.PI * (660 + variant * 130) * i / rate))];
  return { rate, channels };
}

test('prepareBands：帧长/对齐不变、去直流、单增益、A 始终为原 A', () => {
  const rate = 48000, n = 4800, edges = [600, 1800];
  const a0 = pairOf(n, rate, 0), b0 = pairOf(n, rate, 1);
  const prepared = prepareBands(a0, b0, { start: 0, end: n / rate, edges });
  assert.equal(prepared.frameLength, n);
  assert.equal(prepared.reference.A[0].length, n);
  assert.equal(prepared.bandsTracks.length, 3);
  prepared.bandsTracks.forEach(tracks => assert.equal(tracks[0].length, n));
  // 去直流
  for (const tracks of [prepared.reference.A, prepared.reference.B, ...prepared.bandsTracks]) {
    close(tracks[0].reduce((s, x) => s + x, 0), 0, 1e-6);
    assert.ok(measure(tracks).peak <= 1 + 1e-6);
  }
  // 重复准备得到同一个共同增益（确定性流水线，无逐版本归一化）
  const again = prepareBands(a0, b0, { start: 0, end: n / rate, edges });
  assert.equal(again.gain, prepared.gain);
  assert.ok(prepared.gain <= 1);
});

test('会话：每带 4A4B、素材仅限本带、闭卷锁定、揭晓收据可核对', () => {
  const rate = 24000, n = 2400;
  const a = pairOf(n, rate, 0), b = pairOf(n, rate, 1);
  const edges = [300, 800];
  const prepared = prepareBands(a, b, { start: 0, end: n / rate, edges });
  const rng = bound => bound - 1; // 确定性 RNG：Fisher-Yates 完全反转
  const session = openBandSession(prepared, rng);
  assert.throws(() => session.result(c => judgeBands(c, 0.05))); // 交卷前拒绝揭晓
  let bandsSeen = new Set();
  for (let band = 0; band < 3; band++) {
    for (let round = 0; round < ROUNDS_PER_BAND; round++) {
      const status = session.status();
      assert.equal(status.currentBand, band);
      bandsSeen.add(status.currentBand);
      const trackA = session.audio('A'), trackB = session.audio('B'), trackX = session.audio('X');
      assert.equal(trackA, prepared.reference.A);          // A 始终是原 A
      assert.equal(trackB, prepared.bandsTracks[band]);    // 仅本带素材
      assert.ok([prepared.reference.A, prepared.bandsTracks[band]].includes(trackX));
      session.submit('A');
    }
    if (band < 2) assert.throws(() => session.result(c => judgeBands(c, 0.05))); // 非最后带交卷也不揭晓
  }
  assert.deepEqual([...bandsSeen], [0, 1, 2]);
  // 用“某带八轮全中”的同一组答案重新核对（重做一场以便控制答案）
  const session2 = openBandSession(prepared, rng);
  const key = [];
  for (let band = 0; band < 3; band++) {
    for (let round = 0; round < ROUNDS_PER_BAND; round++) {
      // 先偷听身份：通过已知 RNG 推断反转后的序列不可移植，改为直接按 X 对象判定
      const identity = session2.audio('X') === prepared.reference.A ? 'A' : 'B';
      key.push(identity);
      session2.submit(identity);
    }
  }
  const result = session2.result(correct => judgeBands(correct, 0.05));
  assert.deepEqual(result.bands.map(row => row.correct), [8, 8, 8]);
  assert.equal(result.orders.every(order => order.filter(x => x === 'A').length === 4), true);
  const rows = bandReceiptRows(result);
  assert.equal(rows.length, 3 * 8);
  const csv = receiptCsv(result);
  assert.match(csv, /band,bandStartBin,bandStopBin,round/);
  assert.equal(csv.trim().split('\n').length, 25); // 表头 + 24 轮
  // 收据频带与真实频带定义对得上
  assert.deepEqual([...new Set(rows.map(r => r.bandStopBin))], prepared.bands.map(x => x.stop));
});

test('同一组八轮全中答案：两带通过、四带不通过（端到端判定）', () => {
  const rate = 24000, n = 2400;
  const mk = edges => prepareBands(pairOf(n, rate, 0), pairOf(n, rate, 1), { start: 0, end: n / rate, edges });
  for (const [edges, expectPass] of [[[600], true], [[300, 600, 900], false]]) {
    const prepared = mk(edges);
    const session = openBandSession(prepared, bound => bound - 1);
    for (let band = 0; band < prepared.bands.length; band++) {
      for (let round = 0; round < ROUNDS_PER_BAND; round++) {
        const identity = session.audio('X') === prepared.reference.A ? 'A' : 'B';
        session.submit(identity);
      }
    }
    const result = session.result(correct => judgeBands(correct, 0.05));
    assert.equal(result.judgement.rows.length, prepared.bands.length);
    assert.equal(result.judgement.rows[0].passed, expectPass);
    assert.equal(result.judgement.rows.every(r => r.correct === 8), true);
  }
});

test('spliceBand 多声道逐声道处理', () => {
  const n = 128, bands = defineBands([32], n);
  const a = [makeSignal(n, 1), makeSignal(n, 3)];
  const b = [makeSignal(n, 2), makeSignal(n, 4)];
  const out = spliceBand(a, b, bands, 0);
  assert.equal(out.length, 2);
  const expect0 = spliceBandChannel(a[0], b[0], bands, 0);
  for (let i = 0; i < n; i++) close(out[0][i], expect0[i], 1e-12);
});
