// 验收实验台：按任务书构造 48 kHz 素材（A/B 共有低频时标，仅 B 含 10 kHz），
// 用生产模块 prepare / resample / createHandoffController 跑两条核对：
//   1) numericReport：同步 DSP 与位置核算（也供 `npm run demo -- handoff` 使用）
//   2) runNumericHandoff：经控制器+模拟 16k 图的真实续播路径量 alias
//   3) runChaosCheck：迟到通知 + 首次重连失败 + B→X 快速选择 + 完整交卷与身份确认

import { prepare } from '../listening/prepare.js';
import { openSession } from '../listening/session.js';
import { resampleTracks } from '../listening/resample.js';
import { createHandoffController, resumeSampleAfter, resumeErrorSeconds } from '../listening/handoff.js';
import { createMockGraph, scriptedGraphFactory, scriptedRandom } from './mock-audio.js';

export const INPUT_RATE = 48000;
export const NEW_RATE = 16000;
export const SEGMENT_SECONDS = 2;
export const FREEZE_SAMPLE = 35123; // 48k 旧图最后实际渲染样点（非网格对齐值）
export const ALIAS_REJECTION_DB_LIMIT = -45; // 折叠分量至少低 45 dB
export const MARKER_PERIOD = 0.4;
export const MARKER_FREQUENCY = 800;
export const MARKER_SECONDS = 0.024;
export const B_ONLY_FREQUENCY = 10000;
export const EXPECTED_ALIAS_FREQUENCY = 6000; // 10k 在 16k 网格上的镜像 |10k-16k|

// 确定性合成：两路同率同声道；A/B 共有完全同位的低频时标串，B 额外含稳态 10k。
export function makeStimulus() {
  const rate = INPUT_RATE;
  const n = rate * SEGMENT_SECONDS;
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const slot = Math.floor(t / MARKER_PERIOD);
    const local = t - slot * MARKER_PERIOD;
    let marker = 0;
    if (local < MARKER_SECONDS) {
      marker = Math.sin(Math.PI * local / MARKER_SECONDS) *
               Math.sin(2 * Math.PI * MARKER_FREQUENCY * t);
    }
    a[i] = 0.35 * marker;
    b[i] = 0.35 * marker + 0.22 * Math.sin(2 * Math.PI * B_ONLY_FREQUENCY * t);
  }
  return {
    a: { rate, channels: [a] },
    b: { rate, channels: [b] }
  };
}

// 矩形窗 DFT 幅值；调用方需保证 [start, start+length) 对 f 是整数周期。
export function dftAmplitude(x, fs, frequency, start, length) {
  let re = 0;
  let im = 0;
  for (let n = 0; n < length; n++) {
    const phase = 2 * Math.PI * frequency * n / fs;
    re += x[start + n] * Math.cos(phase);
    im -= x[start + n] * Math.sin(phase);
  }
  return (2 * Math.hypot(re, im)) / length;
}

function markerTemplate(rate) {
  const length = Math.round(MARKER_SECONDS * rate);
  const template = new Float64Array(length);
  for (let n = 0; n < length; n++) {
    template[n] = Math.sin(Math.PI * (n / rate) / MARKER_SECONDS) *
                  Math.sin(2 * Math.PI * MARKER_FREQUENCY * n / rate);
  }
  return template;
}

// 用已知时标模板做归一化互相关，定位每个应出现时标的实测起点（样点）。
export function markerTimingErrors(y, rate, anchorSeconds) {
  const template = markerTemplate(rate);
  const results = [];
  for (let k = 0; k * MARKER_PERIOD < SEGMENT_SECONDS - 1e-9; k++) {
    const time = k * MARKER_PERIOD;
    if (time <= anchorSeconds + 0.05 || time > SEGMENT_SECONDS - 0.2) continue;
    const expected = Math.round(time * rate);
    let best = { start: expected, value: -Infinity };
    for (let start = expected - 3; start <= expected + 3; start++) {
      let cross = 0;
      let energyY = 0;
      let energyT = 0;
      for (let n = 0; n < template.length; n++) {
        const i = start + n;
        if (i < 0 || i >= y.length) continue;
        cross += y[i] * template[n];
        energyY += y[i] * y[i];
        energyT += template[n] * template[n];
      }
      const value = cross / Math.sqrt(energyY * energyT || 1);
      if (value > best.value) best = { start, value };
    }
    results.push({ time, expectedIndex: expected, observedIndex: best.start,
      errorSamples: best.start - expected, correlation: Number(best.value.toFixed(4)) });
  }
  return results;
}

function aliasMeasurement(yB16, preparedB48) {
  // 原分量：48k 制备 B 的 0.5–1.5 s（48000 样 = 10k 的整数周期）。
  const originalStart = Math.round(0.5 * INPUT_RATE);
  const originalLength = INPUT_RATE; // 1 s
  const originalAmp = dftAmplitude(preparedB48, INPUT_RATE, B_ONLY_FREQUENCY, originalStart, originalLength);
  // 折叠分量：16k 新图缓冲的 0.9–1.7 s（12800 样 = 6k 的整数周期，避开首尾与续播边界）。
  const foldedStart = Math.round(0.9 * NEW_RATE);
  const foldedLength = Math.round(0.8 * NEW_RATE);
  const foldedAmp = dftAmplitude(yB16, NEW_RATE, EXPECTED_ALIAS_FREQUENCY, foldedStart, foldedLength);
  return { originalAmp, foldedAmp, rejectionDb: 20 * Math.log10(foldedAmp / originalAmp) };
}

// 同步数值报告：直接走生产重采样模块，覆盖位置、时标、抗混叠与电平中性。
export function numericReport() {
  const pair = makeStimulus();
  const prepared = prepare(pair.a, pair.b, { start: 0, end: SEGMENT_SECONDS });
  const [yA] = resampleTracks(prepared.tracks.A, INPUT_RATE, NEW_RATE);
  const [yB] = resampleTracks(prepared.tracks.B, INPUT_RATE, NEW_RATE);

  const anchor = FREEZE_SAMPLE / INPUT_RATE;
  const q = resumeSampleAfter(anchor, NEW_RATE);
  const positionError = resumeErrorSeconds(anchor, q, NEW_RATE);

  const alias = aliasMeasurement(yB, prepared.tracks.B[0]);
  // 对照：不做抗混叠直接三倍抽取，6k 镜像应与原分量近乎同幅（证明度量有效）。
  const naive = new Float32Array(Math.floor(prepared.tracks.B[0].length / 3));
  for (let m = 0; m < naive.length; m++) naive[m] = prepared.tracks.B[0][m * 3];
  const naiveFolded = dftAmplitude(naive, NEW_RATE, EXPECTED_ALIAS_FREQUENCY,
    Math.round(0.9 * NEW_RATE), Math.round(0.8 * NEW_RATE));
  const naiveDb = 20 * Math.log10(naiveFolded / alias.originalAmp);

  const markersA = markerTimingErrors(yA, NEW_RATE, anchor);
  const markersB = markerTimingErrors(yB, NEW_RATE, anchor);

  // 电平保持：恒定直流与 1 kHz 通带信号重采样后增益应≈1（prepare 的匹配结果不被改变）。
  const dc = new Float32Array(INPUT_RATE).fill(0.3);
  const ydc = resampleTracks([dc], INPUT_RATE, NEW_RATE)[0];
  const dcGain = ydc[Math.floor(NEW_RATE / 2)] / 0.3;
  const tone = new Float32Array(INPUT_RATE);
  for (let i = 0; i < INPUT_RATE; i++) tone[i] = Math.sin(2 * Math.PI * 1000 * i / INPUT_RATE);
  const ytone = resampleTracks([tone], INPUT_RATE, NEW_RATE)[0];
  const toneIn = dftAmplitude(tone, INPUT_RATE, 1000, 0, INPUT_RATE);
  const toneOut = dftAmplitude(ytone, NEW_RATE, 1000, 0, NEW_RATE);
  const passbandGainDb = 20 * Math.log10(toneOut / toneIn);

  return {
    inputRate: INPUT_RATE, newRate: NEW_RATE,
    preparedRate: prepared.rate,
    segmentLength: prepared.segment.end - prepared.segment.start,
    freezeSample: FREEZE_SAMPLE, anchorSeconds: anchor,
    resumeSample: q,
    positionErrorSeconds: positionError,
    oneNewIntervalSeconds: 1 / NEW_RATE,
    positionWithinOneInterval: positionError <= 1 / NEW_RATE + 1e-12,
    alias,
    aliasMeets45Db: alias.rejectionDb <= ALIAS_REJECTION_DB_LIMIT,
    naiveControlDb: naiveDb,
    naiveMirrorStrong: naiveDb > -6,
    markersA, markersB,
    markersExact: [...markersA, ...markersB].every(m => m.errorSamples === 0 && m.correlation > 0.99),
    dcGain, passbandGainDb,
    levelNeutral: Math.abs(dcGain - 1) < 1e-4 && Math.abs(passbandGainDb) < 0.05
  };
}

// 经真实控制器 + 模拟图走一遍 round1（种子使 X=B），核对新图缓冲中的折叠分量。
export async function runNumericHandoff() {
  const report = numericReport();
  const pair = makeStimulus();
  const prepared = prepare(pair.a, pair.b, { start: 0, end: SEGMENT_SECONDS });
  const session = openSession(prepared, 4, scriptedRandom([1, 1, 0])); // 顺序 B,A,B,A
  const oldGraph = createMockGraph({ rate: INPUT_RATE, label: 'old-48k' });
  const newGraph = createMockGraph({ rate: NEW_RATE, label: 'new-16k' });
  const factory = scriptedGraphFactory([{ graph: oldGraph }, { graph: newGraph }]);
  const trail = [];
  const controller = createHandoffController({
    prepared,
    resolveTracks: choice => session.audio(choice),
    createGraph: factory.factory,
    onState: snap => trail.push(snap)
  });

  const xIsB = session.audio('X') === prepared.tracks.B;
  const first = await controller.select('X');
  oldGraph.advance(FREEZE_SAMPLE + 1);
  const oldLast = oldGraph.lastRenderedSample();
  await controller.freeze();
  const connected = await controller.connect();

  const graphB = newGraph.buffer[0];
  const graphAlias = aliasMeasurement(graphB, prepared.tracks.B[0]);
  const graphMarkers = markerTimingErrors(graphB, NEW_RATE, FREEZE_SAMPLE / INPUT_RATE);
  const expectedResampledB = resampleTracks(prepared.tracks.B, INPUT_RATE, NEW_RATE)[0];
  const bufferMatchesReference = graphB.length === expectedResampledB.length &&
    graphB.every((v, i) => Math.abs(v - expectedResampledB[i]) < 1e-6);
  const resumeMatches = connected.offsetSamples === report.resumeSample &&
    newGraph.offsetSamples === report.resumeSample;

  await controller.dispose();
  return {
    report, xIsB, firstOk: first.ok, oldLast,
    connected, graphRate: newGraph.rate,
    graphAlias, graphAliasMeets45: graphAlias.rejectionDb <= ALIAS_REJECTION_DB_LIMIT,
    graphMarkers, graphMarkersExact: graphMarkers.every(m => m.errorSamples === 0 && m.correlation > 0.99),
    bufferMatchesReference, resumeMatches, trail
  };
}

// 任务书最后一段的完整混沌序列。
export async function runChaosCheck() {
  const checks = [];
  const check = (name, pass, detail = '') => checks.push({ name, pass: Boolean(pass), detail });
  const text = value => { try { return JSON.stringify(value); } catch { return String(value); } };

  const pair = makeStimulus();
  const prepared = prepare(pair.a, pair.b, { start: 0, end: SEGMENT_SECONDS });
  const referenceA16 = resampleTracks(prepared.tracks.A, INPUT_RATE, NEW_RATE)[0];
  const session = openSession(prepared, 4, scriptedRandom([1, 1, 0])); // B,A,B,A
  const identityTrail = ['B', 'A', 'B', 'A'];

  check('种子轮盘平衡且首轮 X 指向 B', session.audio('X') === prepared.tracks.B,
    `round1 X track is B: ${session.audio('X') === prepared.tracks.B}`);

  // —— 换设备前先正常作答一轮，验证“之前的作答保留” ——
  session.submit('B');
  check('换设备前的作答已记录', session.status().answered === 1);
  check('第二轮 X 改指 A 且不重新抽', session.audio('X') === prepared.tracks.A);
  const xReference = session.audio('X');

  const oldGraph = createMockGraph({ rate: INPUT_RATE, label: 'old-48k' });
  const newGraph = createMockGraph({ rate: NEW_RATE, label: 'new-16k' });
  const factory = scriptedGraphFactory([
    { graph: oldGraph },
    { error: new Error('模拟：第一次重连故意报错（输出设备未就绪）') },
    { graph: newGraph }
  ]);
  const snapshots = [];
  const controller = createHandoffController({
    prepared,
    resolveTracks: choice => session.audio(choice),
    createGraph: factory.factory,
    onState: snap => snapshots.push(snap)
  });

  // 旧连接上试听第二轮的 X（=A，共有低频时标），听到 FREEZE_SAMPLE。
  const played = await controller.select('X');
  check('旧连接在 48k 图上起播', played.ok && oldGraph.rate === 48000 &&
    oldGraph.buffer[0].length === prepared.tracks.A[0].length,
    `rate=${oldGraph.rate} length=${oldGraph.buffer?.[0]?.length}`);
  oldGraph.advance(FREEZE_SAMPLE + 1);
  check('旧图最后实际渲染样点等于冻结锚点', oldGraph.lastRenderedSample() === FREEZE_SAMPLE,
    `lastRendered=${oldGraph.lastRenderedSample()}`);

  // —— 冻结 ——
  const frozen = await controller.freeze();
  const anchorAtFreeze = frozen.anchor;
  check('冻结后进入 handoffPending 且位置按样点时间固定',
    frozen.handoffPending === true && frozen.phase === 'frozen' &&
    Math.abs(anchorAtFreeze - FREEZE_SAMPLE / INPUT_RATE) < 1e-12,
    `anchor=${anchorAtFreeze}s`);
  check('冻结保住了当时试听的 X 路', frozen.frozenChoice === 'X' && frozen.choice === null);

  // 旧连接迟到的播放/结束通知（冻结后、重连前）。
  oldGraph.emitEvent({ type: 'play' });
  oldGraph.emitEvent({ type: 'ended' });
  check('冻结后旧图迟到通知被代际令牌丢弃',
    controller.state.phase === 'frozen' && controller.state.anchor === anchorAtFreeze &&
    controller.state.pending === null,
    `phase=${controller.state.phase} anchor=${controller.state.anchor}`);

  // 连接未完成时交卷必须被界面层守卫拦截（与 room/app.js 同一判定）。
  const answeredBeforeBlock = session.status().answered;
  const appAnswerGuard = guess => {
    if (controller.state.handoffPending) return { blocked: true, reason: '新输出尚未连接完成，不能交本轮答案' };
    session.submit(guess);
    return { blocked: false };
  };
  const blocked = appAnswerGuard('A');
  check('连接未完成不能交本轮答案', blocked.blocked === true &&
    session.status().answered === answeredBeforeBlock,
    blocked.reason);

  // —— 第一次重连故意失败 ——
  const firstConnect = await controller.connect();
  check('第一次重连失败且返回可展示错误', firstConnect.ok === false && /模拟/.test(firstConnect.error),
    firstConnect.error);
  check('重连失败仍停在同一位置、可重试',
    controller.state.phase === 'frozen' && controller.state.attempts === 1 &&
    controller.state.anchor === anchorAtFreeze,
    `attempts=${controller.state.attempts} anchor=${controller.state.anchor}`);
  const failurePrompt = controller.state.lastError;

  // —— 重试成功前快速按 B 再按 X：只有最后一次 X 生效 ——
  controller.select('B');
  controller.select('X');
  check('连接期间选择登记且最后一次 X 覆盖 B', controller.state.pending === 'X',
    `pending=${controller.state.pending}`);
  // 旧通知在失败后再次迟到，仍不得改动状态。
  oldGraph.emitEvent({ type: 'ended' });
  check('失败窗口内旧图结束通知不影响待选与位置',
    controller.state.pending === 'X' && controller.state.anchor === anchorAtFreeze &&
    controller.state.phase === 'frozen');

  // —— 重试成功，新上下文实际 16k ——
  const secondConnect = await controller.connect();
  const expectedQ = resumeSampleAfter(anchorAtFreeze, NEW_RATE);
  check('重试成功并使用新图实际采样率 16000',
    secondConnect.ok === true && secondConnect.rate === NEW_RATE &&
    controller.state.phase === 'live',
    `rate=${secondConnect.rate} choice=${secondConnect.choice}`);
  check('成功新连接响起的是最后选择 X（而非 B 或冻结前之外的路）',
    secondConnect.choice === 'X' && controller.state.choice === 'X');
  check('续播样点是锚点后第一个可播样点且误差≤一个新间隔',
    secondConnect.offsetSamples === expectedQ &&
    resumeErrorSeconds(anchorAtFreeze, expectedQ, NEW_RATE) <= 1 / NEW_RATE + 1e-12,
    `q=${expectedQ} err=${(resumeErrorSeconds(anchorAtFreeze, expectedQ, NEW_RATE) * 1e6).toFixed(2)}us`);
  check('新图轨道由本轮原制备素材按 16k 共同带宽重建且与生产重采样一致',
    newGraph.rate === NEW_RATE &&
    newGraph.buffer[0].length === referenceA16.length &&
    newGraph.buffer[0].every((v, i) => Math.abs(v - referenceA16[i]) < 1e-6));
  const chaosMarkers = markerTimingErrors(newGraph.buffer[0], NEW_RATE, anchorAtFreeze);
  check('续播后 A/B 共有的低频时标落在原选段同一位置（≤1 新样点）',
    chaosMarkers.length > 0 && chaosMarkers.every(m => m.errorSamples === 0),
    text(chaosMarkers));

  // 旧连接通知在新连接响起后才迟到：不得把新图判结束或清空选择/移动位置。
  oldGraph.emitEvent({ type: 'play' });
  oldGraph.emitEvent({ type: 'ended' });
  check('新连接期间旧图迟到通知不干扰新播放图',
    controller.state.phase === 'live' && controller.state.choice === 'X' &&
    controller.state.anchor === anchorAtFreeze, // 迟到旧事件被丢弃，冻结位置不被改动
    `phase=${controller.state.phase} choice=${controller.state.choice} anchor=${controller.state.anchor}`);

  // 同一轮 X 引用不变（未重新抽）。
  check('同轮 X 未重新抽取，仍是冻结前同一轨道引用', session.audio('X') === xReference);

  // 状态轨迹与失败提示均不得提前暴露 X 的身份映射。
  const trailText = snapshots.map(text).join('\n') + '\n' + failurePrompt;
  const leaksIdentity = /identity|"order"|X\s*是\s*[AB]|X 指(向|的是)\s*[AB]/.test(trailText) ||
    snapshots.some(s => JSON.stringify(s).includes('"identity"'));
  check('页面状态轨迹与失败提示不提前暴露 X 身份', !leaksIdentity,
    leaksIdentity ? '发现身份泄漏' : '仅含 A/B/X 选择标签');

  // —— 之后按原盲听规则正常交卷 ——
  // 第二轮（换设备这一轮）作答 A；随后第三轮 B、第四轮 A。
  const round2 = appAnswerGuard('A');
  check('连接完成后第二轮可正常作答且只记录一次',
    !round2.blocked && session.status().answered === 2);
  controller.resetRound();
  session.submit('B'); // 第三轮 X=B
  controller.resetRound();
  session.submit('A'); // 第四轮 X=A
  check('全部轮次交卷后进入揭晓阶段', session.status().phase === 'revealed',
    `answered=${session.status().answered}`);

  const result = session.result();
  check('之前的作答（第一轮 B）保留', result.rounds[0].guess === 'B' && result.rounds[0].correct === true);
  check('正常交卷后才确认四轮 X 身份为 B,A,B,A',
    result.rounds.map(r => r.identity).join(',') === identityTrail.join(','),
    result.rounds.map(r => `${r.round}:${r.guess}/${r.identity}`).join(' '));
  check('换设备所在第二轮身份确认为 A 且作答命中',
    result.rounds[1].identity === 'A' && result.rounds[1].guess === 'A' && result.rounds[1].correct);
  check('整轮结果全部命中且收据含原电平匹配', result.correct === 4 &&
    result.match.applied && result.match.rate === INPUT_RATE);

  await controller.dispose();
  return { checks, result: { correct: result.correct, rounds: result.rounds } };
}

// 冻结时没有正在试听的声音、连接期间也未作新选择：连好后必须静音；
// 之后再点 A/B/X 才从选段起点（anchor=0）起播。
export async function runSilentCheck() {
  const checks = [];
  const check = (name, pass, detail = '') => checks.push({ name, pass: Boolean(pass), detail });
  const pair = makeStimulus();
  const prepared = prepare(pair.a, pair.b, { start: 0, end: SEGMENT_SECONDS });
  const session = openSession(prepared, 4, scriptedRandom([1, 1, 0]));
  const graph = createMockGraph({ rate: NEW_RATE, label: 'silent-16k' });
  const factory = scriptedGraphFactory([{ graph }]);
  const controller = createHandoffController({
    prepared,
    resolveTracks: choice => session.audio(choice),
    createGraph: factory.factory
  });

  await controller.freeze(); // 尚未起播任何声音
  check('无声冻结进入 pending 且无冻结路', controller.state.handoffPending &&
    controller.state.frozenChoice === null, `phase=${controller.state.phase}`);

  const connected = await controller.connect();
  check('无新选择时连接成功但不播放任何源（保持静音）',
    connected.ok === true && connected.choice === null && graph.buffer === null,
    `choice=${connected.choice} playCalled=${graph.buffer !== null}`);
  check('静音连接后状态为 live 且可作答门控放行',
    controller.state.phase === 'live' && controller.state.handoffPending === false);

  const played = await controller.select('X');
  check('静音连接后首次选择 X 从选段起点 q=0 起播',
    played.ok === true && played.choice === 'X' && graph.offsetSamples === 0 && graph.buffer !== null,
    `offset=${graph.offsetSamples}`);

  await controller.dispose();
  return { checks };
}
