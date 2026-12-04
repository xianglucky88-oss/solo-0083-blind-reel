// 交叉实验端到端核对（无第三方依赖，全部走生产模块）：
// 1) 生成校准立体声 WAV：只有原左声道能区分 A/B，且该声道峰值更高；
// 2) 用生产管线 prepareCross 做去直流/单一增益/四条件路由，并把 8 条条件轨写成 WAV 回读核对；
// 3) 用“原声道与输出耳侧同侧全中、异侧全错”的脚本作答记录走完 openCrossSession 交卷；
// 4) 用独立枚举复算 6^4 随机域的交互差精确概率，并把收据落盘供 cross-recompute.js 复算。
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePcm16Wav } from './wav.js';
import { wave } from '../listening/wave.js';
import { prepareCross } from '../listening/cross-prepare.js';
import {
  lockCrossDesign,
  CROSS_CONDITIONS,
  CONDITION_IDS,
  CONDITION_BY_ID
} from '../listening/cross-design.js';
import { openCrossSession } from '../listening/cross-session.js';
import { recomputeCross } from '../listening/cross-score.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const verifyDir = join(root, 'verify');
const conditionDir = join(verifyDir, 'conditions');
await mkdir(conditionDir, { recursive: true });

// readFile 可能返回共享池 Buffer，这里切出精确的 WAV 字节区间再交给 wave()。
async function readWavArrayBuffer(path) {
  const bytes = await readFile(path);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

const results = [];
const failures = [];
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition), detail: detail === undefined ? null : detail });
  if (!condition) failures.push(name);
  const tag = condition ? 'PASS' : 'FAIL';
  console.log(`[${tag}] ${name}${detail ? ` — ${JSON.stringify(detail)}` : ''}`);
}
const peakOf = track => {
  let peak = 0;
  for (const x of track) peak = Math.max(peak, Math.abs(x));
  return peak;
};
const maxDiff = (x, y) => {
  let worst = 0;
  for (let i = 0; i < Math.min(x.length, y.length); i++) worst = Math.max(worst, Math.abs(x[i] - y[i]));
  return worst;
};

// ---------- 1) 校准素材：仅原左可区分 A/B，且原左峰值更高 ----------
const RATE = 24000;
const DURATION = 4;
const N = RATE * DURATION;
const noteSequence = [196, 233.08, 261.63, 293.66, 233.08, 196, 174.61, 196];
function envelopeAt(time) {
  const local = time % 0.5;
  return Math.min(1, local / 0.025) * Math.exp(-local * 4.5);
}
const sharedLeftCarrier = new Float32Array(N);
const markerA = new Float32Array(N);
const markerB = new Float32Array(N);
const identicalRight = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const time = i / RATE;
  const note = noteSequence[Math.floor(time / 0.5) % noteSequence.length];
  const envelope = envelopeAt(time);
  sharedLeftCarrier[i] = 0.62 * envelope * Math.sin(2 * Math.PI * time * note);
  const slot = time % 1;
  if (slot < 0.3) {
    const markerEnvelope = Math.min(1, slot / 0.02) * Math.exp(-Math.max(0, slot - 0.02) * 5);
    markerA[i] = 0.22 * markerEnvelope * Math.sin(2 * Math.PI * 880 * time);
    markerB[i] = 0.22 * markerEnvelope * Math.sin(2 * Math.PI * 1320 * time);
  }
  identicalRight[i] = 0.18 * Math.sin(2 * Math.PI * 110 * time + 0.3);
}
const calibA = { rate: RATE, channels: [Float32Array.from(sharedLeftCarrier, (x, i) => x + markerA[i]), identicalRight] };
const calibB = { rate: RATE, channels: [Float32Array.from(sharedLeftCarrier, (x, i) => x + markerB[i]), identicalRight.slice()] };

const calibAPath = join(verifyDir, 'calib-A.wav');
const calibBPath = join(verifyDir, 'calib-B.wav');
await writePcm16Wav(calibAPath, RATE, calibA.channels);
await writePcm16Wav(calibBPath, RATE, calibB.channels);
console.log(`已写出校准 WAV：${calibAPath} , ${calibBPath}`);

const parsedA = wave(await readWavArrayBuffer(calibAPath));
const parsedB = wave(await readWavArrayBuffer(calibBPath));
check('校准文件为同采样率立体声', parsedA.rate === RATE && parsedB.rate === RATE && parsedA.channels.length === 2 && parsedB.channels.length === 2, { rate: parsedA.rate });
check('校准素材仅原左声道 A/B 不同（原右逐样点相同）',
  maxDiff(parsedA.channels[1], parsedB.channels[1]) === 0 && maxDiff(parsedA.channels[0], parsedB.channels[0]) > 1e-4,
  { rightMaxDiff: maxDiff(parsedA.channels[1], parsedB.channels[1]), leftMaxDiff: maxDiff(parsedA.channels[0], parsedB.channels[0]) });
const rawLeftPeak = Math.max(peakOf(parsedA.channels[0]), peakOf(parsedB.channels[0]));
const rawRightPeak = Math.max(peakOf(parsedA.channels[1]), peakOf(parsedB.channels[1]));
check('可区分的原左声道峰值更高', rawLeftPeak > rawRightPeak * 2, { rawLeftPeak: Number(rawLeftPeak.toFixed(4)), rawRightPeak: Number(rawRightPeak.toFixed(4)) });

// ---------- 2) 生产管线准备交叉素材 ----------
const prepared = prepareCross(parsedA, parsedB, { start: 0, end: DURATION });
check('四条共用一个增益且只衰减', prepared.gain <= 1 + 1e-12 && prepared.gain > 0, { gain: prepared.gain });
check('增益后最高峰不超过原上限 1.0', prepared.peakAfterGain <= 1 + 1e-7, { peakAfterGain: prepared.peakAfterGain, ceiling: prepared.ceiling });
const leftProcessedPeak = Math.max(prepared.channelInfo['A.L'].peakAfterGain, prepared.channelInfo['B.L'].peakAfterGain);
const rightProcessedPeak = Math.max(prepared.channelInfo['A.R'].peakAfterGain, prepared.channelInfo['B.R'].peakAfterGain);
check('共用增益后原左峰值仍高于原右（相对电平关系保留）', leftProcessedPeak > rightProcessedPeak * 2, { leftProcessedPeak: Number(leftProcessedPeak.toFixed(4)), rightProcessedPeak: Number(rightProcessedPeak.toFixed(4)) });
check('处理后原右 A/B 仍逐样点相同', maxDiff(prepared.channels.A.R, prepared.channels.B.R) === 0);
check('处理后原左 A/B 仍可区分', maxDiff(prepared.channels.A.L, prepared.channels.B.L) > 1e-4);

// 独立重算一遍去直流 + 单一增益 + 路由，逐样点核对四个条件的实际声道。
function independentPrepare(a, b, startSeconds, endSeconds) {
  const start = Math.round(startSeconds * a.rate);
  const end = Math.round(endSeconds * a.rate);
  const dc = {};
  for (const [material, source] of [['A', a], ['B', b]]) {
    for (const [sideName, sideIndex] of [['L', 0], ['R', 1]]) {
      const raw = source.channels[sideIndex].slice(start, end);
      let mean = 0;
      for (const x of raw) mean += x;
      mean /= raw.length;
      dc[`${material}${sideName}`] = Float32Array.from(raw, x => x - mean);
    }
  }
  let globalPeak = 0;
  for (const key of Object.keys(dc)) for (const x of dc[key]) globalPeak = Math.max(globalPeak, Math.abs(x));
  const gain = Math.min(1, 1 / globalPeak);
  const scaled = {};
  for (const key of Object.keys(dc)) scaled[key] = Float32Array.from(dc[key], x => x * gain);
  return { gain, globalPeak, scaled, length: end - start };
}
const independent = independentPrepare(parsedA, parsedB, 0, DURATION);
check('独立重算的单一增益与生产模块一致', Math.abs(independent.gain - prepared.gain) < 1e-12, { independentGain: independent.gain, productionGain: prepared.gain });

const routingMatrix = [];
for (const condition of prepared.conditions) {
  const earIndex = condition.earSide === 'L' ? 0 : 1;
  for (const material of ['A', 'B']) {
    const expectedKey = `${material}${condition.origSide}`;
    const expected = independent.scaled[expectedKey];
    const routed = condition.tracks[material];
    const silentIndex = earIndex === 0 ? 1 : 0;
    const activeDiff = maxDiff(routed[earIndex], expected);
    const silentPeak = peakOf(routed[silentIndex]);
    const sameReference = routed[earIndex] === prepared.channels[material][condition.origSide];
    check(`${condition.id} 的 ${material} 轨：${condition.earSide} 耳为指定原声道、另一耳全零`,
      routed.length === 2 && routed[0].length === independent.length && activeDiff < 1e-6 && silentPeak === 0 && sameReference,
      { activeSampleMaxDiff: activeDiff, silentPeak, sameReference });
    routingMatrix.push({ condition: condition.id, material, activeEar: condition.earSide, silentEar: condition.earSide === 'L' ? 'R' : 'L', activeSampleMaxDiff: activeDiff, silentPeak });
  }
  // 写出四个条件的 A/B 实际试听 WAV，供人工/编辑器核对“四种实际声道”。
  await writePcm16Wav(join(conditionDir, `${condition.id}-A.wav`), RATE, condition.tracks.A);
  await writePcm16Wav(join(conditionDir, `${condition.id}-B.wav`), RATE, condition.tracks.B);
}

// 回读写出的条件 WAV，确认落盘文件的左右耳路由与量化后信号正确。
for (const condition of prepared.conditions) {
  for (const material of ['A', 'B']) {
    const path = join(conditionDir, `${condition.id}-${material}.wav`);
    const reread = wave(await readWavArrayBuffer(path));
    const earIndex = condition.earSide === 'L' ? 0 : 1;
    const silentIndex = earIndex === 0 ? 1 : 0;
    const expected = condition.tracks[material][earIndex];
    check(`落盘条件 WAV ${condition.id}-${material}.wav 回读路由正确`,
      reread.channels.length === 2 && peakOf(reread.channels[silentIndex]) === 0 && maxDiff(reread.channels[earIndex], expected) < 4e-5,
      { rereadRate: reread.rate, activeRoundtripMaxDiff: maxDiff(reread.channels[earIndex], expected) });
  }
}
console.log(`已写出 8 条条件轨 WAV 到 ${conditionDir}`);

// ---------- 2b) 衰减分支：构造去直流后峰值超过满刻度的强直流信号 ----------
const strongDcLength = 8000;
const strongDcLeft = new Float32Array(strongDcLength);
for (let i = 0; i < strongDcLength; i++) strongDcLeft[i] = i % 10 === 0 ? -0.9 : 0.9; // 均值 0.72，去直流后峰值 1.62
const silenceTrack = () => new Float32Array(strongDcLength);
const edgePrepared = prepareCross(
  { rate: 8000, channels: [strongDcLeft, silenceTrack()] },
  { rate: 8000, channels: [silenceTrack(), silenceTrack()] },
  { start: 0, end: 1 }
);
check('强直流场景触发衰减且峰值回到原上限内', edgePrepared.gain < 1 && Math.abs(edgePrepared.gain * 1.62 - 1) < 1e-5 && edgePrepared.peakAfterGain <= 1 + 1e-7,
  { gain: edgePrepared.gain, peakAfterGain: edgePrepared.peakAfterGain });
check('衰减时四条仍共用同一增益', Math.abs(edgePrepared.channels.A.L[1] - (0.9 - 0.72) * edgePrepared.gain) < 1e-6);

// ---------- 3) 锁定的确定性设计 + 同侧全中/异侧全错作答记录，走生产会话交卷 ----------
// 与 tools/scenarios.js 既有确定性注入同风格：random(bound) => bound-1，
// 于是每格抽中序列索引 5（BBAA），Fisher-Yates 不交换，混排按条件/格内轮位原序。
const canonicalRandom = bound => bound - 1;
const design = lockCrossDesign({ random: canonicalRandom });
check('确定性锁定：四格均为 BBAA 且混排为原序',
  CONDITION_IDS.every(id => design.sequenceIndices[id] === 5) &&
  design.schedule.map(s => `${s.conditionId}#${s.cellRound}`).join(',') ===
    CONDITION_IDS.flatMap(id => [1, 2, 3, 4].map(r => `${id}#${r}`)).join(','),
  { sequenceIndices: design.sequenceIndices });

const session = openCrossSession(prepared, {
  design,
  receiptMeta: { recordType: 'scripted-verification', note: '核对用脚本记录：按锁定答案构造“原声道与输出耳侧同侧全中、异侧全错”，非真人听测' }
});
for (let slot = 0; slot < 16; slot++) {
  const slotRecord = design.schedule[slot];
  const meta = CONDITION_BY_ID[slotRecord.conditionId];
  const identity = design.sequences[slotRecord.conditionId][slotRecord.cellRound - 1];
  const guess = meta.sameSide ? identity : (identity === 'A' ? 'B' : 'A');
  session.submit(guess);
}
const receipt = session.result();
check('脚本记录 graded 结果：同侧两格 4/4、异侧两格 0/4',
  receipt.analysis.hits.OL_EL === 4 && receipt.analysis.hits.OR_ER === 4 &&
  receipt.analysis.hits.OL_ER === 0 && receipt.analysis.hits.OR_EL === 0 && receipt.correct === 8,
  { hits: receipt.analysis.hits, correct: receipt.correct });
check('实测交互差为最大值 +2.0，原侧差与耳侧差为 0',
  Math.abs(receipt.analysis.differences.dInteraction - 2) < 1e-12 &&
  Math.abs(receipt.analysis.differences.dOriginal) < 1e-12 &&
  Math.abs(receipt.analysis.differences.dEar) < 1e-12,
  receipt.analysis.differences);
const interactionTest = receipt.analysis.random.tests.interaction;
check('生产枚举：交互差双侧精确概率 = 2/1296 = 1/648',
  interactionTest.extreme === 2 && interactionTest.domainSize === 1296 &&
  Math.abs(interactionTest.probability - 2 / 1296) < 1e-18,
  { extreme: interactionTest.extreme, domainSize: interactionTest.domainSize, probability: interactionTest.probability });

// ---------- 4) 独立枚举器（在本脚本内重写，不调用 cross-score 的枚举） ----------
const SIX = [
  ['A', 'A', 'B', 'B'], ['A', 'B', 'A', 'B'], ['A', 'B', 'B', 'A'],
  ['B', 'A', 'A', 'B'], ['B', 'A', 'B', 'A'], ['B', 'B', 'A', 'A']
];
const guessByCell = Object.fromEntries(CONDITION_IDS.map(id => [id, [null, null, null, null]]));
for (const row of receipt.rounds) guessByCell[row.conditionId][row.cellRound - 1] = row.guess;
const independentExtremeTuples = [];
let independentExtremeCount = 0;
for (let i0 = 0; i0 < 6; i0++) for (let i1 = 0; i1 < 6; i1++) for (let i2 = 0; i2 < 6; i2++) for (let i3 = 0; i3 < 6; i3++) {
  const indices = [i0, i1, i2, i3];
  const hits = indices.map((sequenceIndex, cellIndex) => {
    let hit = 0;
    for (let position = 0; position < 4; position++) {
      if (guessByCell[CONDITION_IDS[cellIndex]][position] === SIX[sequenceIndex][position]) hit++;
    }
    return hit;
  });
  const dInteraction = (hits[0] / 4 - hits[1] / 4) - (hits[2] / 4 - hits[3] / 4);
  if (Math.abs(dInteraction) >= 2 - 1e-12) {
    independentExtremeCount++;
    independentExtremeTuples.push(indices);
  }
}
check('独立枚举与生产概率一致，且极端联合序列恰为 (0,0,0,0) 与 (5,5,5,5)',
  independentExtremeCount === interactionTest.extreme &&
  JSON.stringify(independentExtremeTuples) === JSON.stringify([[0, 0, 0, 0], [5, 5, 5, 5]]),
  { independentExtremeCount, independentExtremeTuples });

// 模拟“下载收据 → 另起复算”：JSON 序列化往返后用 recomputeCross 重算。
const receiptPath = join(verifyDir, 'cross-receipt.json');
await writeFile(receiptPath, JSON.stringify(receipt, null, 2), 'utf8');
const reparsed = JSON.parse(await readFile(receiptPath, 'utf8'));
const recomputed = recomputeCross(reparsed);
check('下载收据复算得到同一交互概率',
  recomputed.random.tests.interaction.extreme === interactionTest.extreme &&
  recomputed.random.tests.interaction.probability === interactionTest.probability &&
  Math.abs(recomputed.differences.dInteraction - 2) < 1e-12);

// 真实 crypto 随机路径也锁定一场（只用于证明浏览器同路径可用，不进入本次收据）。
const liveDesign = lockCrossDesign();
check('crypto 路径可锁定合法设计（四格索引 0..5、16 槽覆盖四条件各 4 次）',
  CONDITION_IDS.every(id => Number.isInteger(liveDesign.sequenceIndices[id]) && liveDesign.sequenceIndices[id] >= 0 && liveDesign.sequenceIndices[id] < 6) &&
  liveDesign.schedule.length === 16 &&
  CONDITION_IDS.every(id => liveDesign.schedule.filter(s => s.conditionId === id).length === 4),
  { sequenceIndices: liveDesign.sequenceIndices, schedule: liveDesign.schedule.map(s => `${s.slot}:${s.conditionId}#${s.cellRound}`) });

const report = {
  generatedAt: new Date().toISOString(),
  calibrationMaterial: {
    files: ['verify/calib-A.wav', 'verify/calib-B.wav'],
    rate: RATE, durationSeconds: DURATION,
    design: '两份均为立体声；仅原左声道的 A/B 标记不同（880 Hz vs 1320 Hz 标记叠加在共有高电平载体上）；原右声道两素材逐样点相同且电平更低',
    rawLeftPeak: Number(rawLeftPeak.toFixed(6)), rawRightPeak: Number(rawRightPeak.toFixed(6))
  },
  preparation: {
    gain: prepared.gain,
    globalPeakAfterDc: prepared.globalPeakAfterDc,
    peakAfterGain: prepared.peakAfterGain,
    ceiling: prepared.ceiling,
    channels: prepared.preparation.channels
  },
  routingMatrix,
  conditionWavFiles: CROSS_CONDITIONS.flatMap(c => [`verify/conditions/${c.id}-A.wav`, `verify/conditions/${c.id}-B.wav`]),
  scriptedRecord: {
    type: receipt.recordType,
    note: receipt.note,
    designRandom: 'injected canonicalRandom = bound => bound - 1（每格抽中 BBAA=序列索引5，混排不交换）',
    sequenceIndices: design.sequenceIndices,
    schedule: design.schedule,
    hits: receipt.analysis.hits,
    differences: receipt.analysis.differences,
    interactionProbability: interactionTest,
    independentEnumeration: { extremeCount: independentExtremeCount, extremeTuples: independentExtremeTuples, domainSize: 1296 }
  },
  attenuationEdge: { gain: edgePrepared.gain, peakAfterGain: edgePrepared.peakAfterGain },
  checks: results,
  receiptPath: 'verify/cross-receipt.json',
  recomputeCommand: 'node tools/cross-recompute.js verify/cross-receipt.json'
};
await writeFile(join(verifyDir, 'verification-report.json'), JSON.stringify(report, null, 2), 'utf8');

console.log('\n===== 交叉核对结论 =====');
console.log(`检查项 ${results.length}，失败 ${failures.length}`);
console.log(`交互差实测 D_交互 = ${receipt.analysis.differences.dInteraction}（${receipt.analysis.differences.dInteraction * 100} pp）`);
console.log(`精确随机概率 P(|D_交互| >= 2) = ${interactionTest.extreme}/${interactionTest.domainSize} = ${interactionTest.probability.toFixed(10)} = 1/648`);
console.log(`产物目录：${verifyDir}`);
if (failures.length) {
  console.error('失败检查：' + failures.join('；'));
  process.exit(1);
}
console.log('全部核对通过。');
