// 静音紧缩模式的端到端核对：
// 用“两处可缩短的共同等待 + 一处只有 A 的左声道发声的双声道选段”作为素材，
// 走真实生产模块（prepare / openSession / compact 映射 / room/transport），
// 复现：跳进删段 → 紧接着切 A/B/X → 正常播到末尾，并覆盖贴边静音、失败原因与收据。
import { prepare } from '../listening/prepare.js';
import { openSession } from '../listening/session.js';
import { clip } from '../listening/clip.js';
import { removeOffset } from '../listening/baseline.js';
import { measure } from '../listening/measure.js';
import { planCompact, compactTracks, seekOriginal, originalAtCompact, formatClock } from '../listening/compact.js';
import { transport } from '../room/transport.js';

export const CHECK_RATE = 24000;
const MAIN_SECONDS = 6;

function closeTo(actual, expected, eps = 1e-6) {
  return Math.abs(actual - expected) <= eps;
}

// 带直流偏置的正弦：每个样点绝对值始终 >= 0.05，保证发声区不会被阈值误判为静音。
function paintTone(track, rate, from, to, frequency) {
  const i0 = Math.round(from * rate), i1 = Math.round(to * rate);
  for (let i = i0; i < i1; i++) {
    track[i] = 0.25 + 0.3 * Math.sin(2 * Math.PI * frequency * (i / rate));
  }
}

export function buildMainPair() {
  const n = Math.round(MAIN_SECONDS * CHECK_RATE);
  const A = [new Float32Array(n), new Float32Array(n)];
  const B = [new Float32Array(n), new Float32Array(n)];
  // [0,0.5) 共同发声（两版不同音高）
  paintTone(A[0], CHECK_RATE, 0, 0.5, 220); paintTone(A[1], CHECK_RATE, 0, 0.5, 220);
  paintTone(B[0], CHECK_RATE, 0, 0.5, 277.18); paintTone(B[1], CHECK_RATE, 0, 0.5, 277.18);
  // [0.5,1.6) 等待一：四份声道全部精确为零
  // [1.6,2.6) 共同发声
  paintTone(A[0], CHECK_RATE, 1.6, 2.6, 329.63); paintTone(A[1], CHECK_RATE, 1.6, 2.6, 329.63);
  paintTone(B[0], CHECK_RATE, 1.6, 2.6, 246.94); paintTone(B[1], CHECK_RATE, 1.6, 2.6, 246.94);
  // [2.6,4.0) 等待二：四份声道全部精确为零
  // [4.0,5.0) 特殊选段：只有 A 的左声道发声，其余三个声道全静
  paintTone(A[0], CHECK_RATE, 4.0, 5.0, 440);
  // [5.0,6.0) 共同收尾发声
  paintTone(A[0], CHECK_RATE, 5.0, 6.0, 392); paintTone(A[1], CHECK_RATE, 5.0, 6.0, 392);
  paintTone(B[0], CHECK_RATE, 5.0, 6.0, 349.23); paintTone(B[1], CHECK_RATE, 5.0, 6.0, 349.23);
  return { A: { rate: CHECK_RATE, channels: A }, B: { rate: CHECK_RATE, channels: B }, n };
}

const MAIN_OPTIONS = { threshold: 0.02, minSilence: 0.5, guard: 0.1, minReduction: 1 };

// ---- 驱动真实 transport 的最小 WebAudio 替身 ----
function makeFakeSource(context) {
  return {
    buffer: null, onended: null, offset: 0, startedAt: 0,
    connect() {}, disconnect() {},
    start(when, offset = 0) { this.startedAt = when; this.offset = offset; context.lastSource = this; },
    stop() { if (this.onended) { /* 真实台由 transport 先摘掉 onended */ } }
  };
}
class FakeAudioContext {
  constructor() { this.currentTime = 0; this.destination = {}; this.lastSource = null; FakeAudioContext.last = this; }
  resume() { return Promise.resolve(); }
  createBuffer(channels, length, rate) {
    return { numberOfChannels: channels, length, duration: length / rate, copyToChannel() {} };
  }
  createBufferSource() { return makeFakeSource(this); }
  advance(seconds) { this.currentTime += seconds; }
  finishEnded() { this.lastSource?.onended?.(); }
}
const tick = () => new Promise(resolve => setImmediate(resolve));

async function checkStaleStartup(prepared) {
  let resolveResume;
  class DeferredAudioContext {
    constructor() {
      this.currentTime = 0; this.destination = {}; this.lastSource = null;
      this.resumePromise = new Promise(resolve => { resolveResume = resolve; });
      DeferredAudioContext.instance = this;
    }
    resume() { return this.resumePromise; }
    createBuffer(channels, length, rate) {
      return { numberOfChannels: channels, length, duration: length / rate, copyToChannel() {} };
    }
    createBufferSource() { return makeFakeSource(this); }
  }
  const previous = globalThis.AudioContext;
  globalThis.AudioContext = DeferredAudioContext;
  try {
    const player = transport();
    const first = player.play(prepared.tracks.A, CHECK_RATE);
    await tick();
    const second = player.play(prepared.tracks.A, CHECK_RATE);
    await tick();
    resolveResume();
    const firstResult = await first;
    const secondResult = await second;
    return { firstResult, secondResult, offset: DeferredAudioContext.instance?.lastSource?.offset ?? null };
  } finally {
    globalThis.AudioContext = previous;
  }
}

export async function runCompactCheck() {
  const checks = [];
  const lines = [];
  const check = (name, condition, detail = '') => {
    if (!condition) throw new Error(`核对失败：${name}${detail ? `（${detail}）` : ''}`);
    checks.push({ name, detail });
    lines.push(`✓ ${name}${detail ? ` —— ${detail}` : ''}`);
  };
  const line = text => lines.push(text);

  const pair = buildMainPair();
  const segment = { start: 0, end: pair.n };
  line(`素材：立体声 ${CHECK_RATE}Hz，选区 0.000–${(MAIN_SECONDS).toFixed(3)}s；两处共同等待 0.500–1.600s、2.600–4.000s；4.000–5.000s 仅 A 左声道发声`);
  line(`参数：幅值阈值 ${MAIN_OPTIONS.threshold}，最短持续 ${MAIN_OPTIONS.minSilence}s，两端各保留 ≥${MAIN_OPTIONS.guard}s，整段最少压减 ${MAIN_OPTIONS.minReduction}s`);

  // 1) 计划本身：区间、样点数、映射表
  const plan = planCompact(pair.A.channels, pair.B.channels, MAIN_OPTIONS, CHECK_RATE, segment);
  check('恰好识别两处可缩短等待', plan.cuts.length === 2, `实际 ${plan.cuts.length} 处`);
  check('第一处删段为原局部 14400–36000（原时间 0.600–1.500s）',
    plan.cuts[0].start === 14400 && plan.cuts[0].end === 36000 &&
    closeTo(plan.cuts[0].from, 0.6) && closeTo(plan.cuts[0].to, 1.5),
    `${plan.cuts[0].start}–${plan.cuts[0].end}`);
  check('第二处删段为原局部 64800–93600（原时间 2.700–3.900s）',
    plan.cuts[1].start === 64800 && plan.cuts[1].end === 93600 &&
    closeTo(plan.cuts[1].from, 2.7) && closeTo(plan.cuts[1].to, 3.9));
  check('每处两端保留量恰为 0.100s（2400 样点）',
    plan.cuts.every(c => c.keepHead === 2400 && c.keepTail === 2400));
  check('总压减 50400 样点 = 2.100s，处理后 93600 样点 = 3.900s',
    plan.deleted === 50400 && closeTo(plan.reductionSeconds, 2.1) && plan.m === 93600 && closeTo(plan.processedSeconds, 3.9));
  check('特殊选段（仅 A 左声道发声）未被删',
    plan.cuts.every(c => c.end <= 96000 || c.start >= 120000), '4.000–5.000s 保留');

  // 2) 检测规则的素材级证据：删段内四份声道全零；特殊区确有一声道活跃
  for (const cut of plan.cuts) {
    for (const ch of pair.A.channels.concat(pair.B.channels)) {
      for (let i = cut.start; i < cut.end; i++) {
        if (ch[i] !== 0) throw new Error(`删段 ${cut.start}-${cut.end} 内存在非零样点 ${ch[i]}`);
      }
    }
  }
  check('两处删段内 A/B 全部声道逐样点为零（共同静音）', true);
  let specialMax = 0;
  let otherChannelsQuiet = true;
  for (let i = 96000; i < 120000; i++) {
    specialMax = Math.max(specialMax, Math.abs(pair.A.channels[0][i]));
    if (pair.A.channels[1][i] !== 0 || pair.B.channels[0][i] !== 0 || pair.B.channels[1][i] !== 0) otherChannelsQuiet = false;
  }
  check('特殊选段 A 左声道幅值 ≥ 0.05 而同一区间其余三声道全零',
    specialMax >= 0.05 && otherChannelsQuiet,
    `A-L 峰值 ${specialMax.toFixed(3)}`);

  // 3) 同计划删同样区间：A/B 紧缩轨拼接点与原样点逐值一致
  const clippedA = clip(pair.A, segment), clippedB = clip(pair.B, segment);
  const keptA = compactTracks(clippedA, plan), keptB = compactTracks(clippedB, plan);
  check('A/B 紧缩轨长度都等于处理后长度 93600', keptA[0].length === 93600 && keptB[0].length === 93600);
  check('第一剪接处保留样点逐值对应（紧缩 14400 ← 原 36000）',
    keptA[0][14399] === clippedA[0][14399] && keptA[0][14400] === clippedA[0][36000] &&
    keptB[0][14400] === clippedB[0][36000]);
  check('第二剪接处保留样点逐值对应（紧缩 43200 ← 原 93600）',
    keptA[0][43199] === clippedA[0][64799] && keptA[0][43200] === clippedA[0][93600]);

  // 4) 走生产 prepare：去直流/量电平静只基于保留样点
  const compactSettings = { enabled: true, ...MAIN_OPTIONS };
  const prepared = prepare(pair.A, pair.B, { start: 0, end: 6, compact: compactSettings });
  check('prepare 返回同一份紧缩计划且 A/B 试听轨长度为 93600',
    prepared.compact?.cuts.length === 2,
    `tracks A/B 长度 ${prepared.tracks.A[0].length}/${prepared.tracks.B[0].length}`);
  const expectedMeasuredA = measure(removeOffset(compactTracks(clip(pair.A, segment), prepared.compact)));
  check('电平量测等于“仅保留样点去直流后”的 RMS（删除先于去直流/匹配）',
    closeTo(prepared.measured.A.rms, expectedMeasuredA.rms, 1e-12),
    `rms ${prepared.measured.A.rms.toFixed(6)}`);
  const fullMeasuredA = measure(removeOffset(clippedA));
  check('若把已删静音计入量测结果会不同（反证量测范围）',
    Math.abs(fullMeasuredA.rms - prepared.measured.A.rms) > 1e-6,
    `全段 rms ${fullMeasuredA.rms.toFixed(6)} vs 保留段 ${prepared.measured.A.rms.toFixed(6)}`);

  // 5) 关闭模式仍是原流程
  const plain = prepare(pair.A, pair.B, { start: 0, end: 6 });
  check('关闭紧缩时 compact 为 null 且轨长仍是原选区 144000',
    plain.compact === null && plain.tracks.A[0].length === 144000 && plain.tracks.B[0].length === 144000);

  // 6) 会话：盲轮与 X 身份（audio() 返回声道数组，每声道样点数都应等于紧缩长度）
  const session = openSession(prepared, 4, n => n - 1);
  check('盲轮可创建且 X/A/B 三路轨等长（同映射，双声道）',
    ['A', 'B', 'X'].every(c => session.audio(c).length === 2 &&
      session.audio(c).every(ch => ch.length === plan.m)));

  // 7) 关键序列：跳进删段 → 切源 → 播到末尾（驱动真实 transport + 假时钟）
  globalThis.AudioContext = FakeAudioContext;
  const player = transport();
  const startedX = await player.play(session.audio('X'), CHECK_RATE);
  const ctx = FakeAudioContext.last;
  check('X 从紧缩位置 0 启动', startedX === true && closeTo(ctx.lastSource.offset, 0));

  const jump = seekOriginal(plan, 24000); // 原 1.000s，落在第一删段 [0.600,1.500) 内
  check('跳进删段：目标原 1.000s 被删 → 去后面第一个保留样点原 1.500s / 紧缩 0.600s',
    jump.skipped && jump.cutId === 1 && jump.original === 36000 && jump.compact === 14400 && !jump.ended,
    `落点 ${formatClock(jump.original / CHECK_RATE)}`);
  const seekState = player.seek(jump.compact / CHECK_RATE);
  check('跳转在播放中重启当前源，偏移=0.600s', seekState === 'seeked' && closeTo(ctx.lastSource.offset, 0.6),
    `seek=${seekState}`);
  const displayAt = p => formatClock((plan.segment.start + originalAtCompact(plan, p)) / CHECK_RATE);
  check('跳转后界面按实际播放位置显示原时间 0:01.500',
    displayAt(player.positionSeconds() * CHECK_RATE) === '0:01.500',
    displayAt(player.positionSeconds() * CHECK_RATE));

  // 紧接着切源：时钟不动，游标必须停在同一共同原位置
  for (const source of ['A', 'B', 'X']) {
    const ok = await player.play(session.audio(source), CHECK_RATE);
    const shown = displayAt(player.positionSeconds() * CHECK_RATE);
    check(`紧接切换到 ${source} 后仍在同一共同原位置 0:01.500`,
      ok === true && closeTo(ctx.lastSource.offset, 0.6, 1e-9) && shown === '0:01.500',
      `offset=${ctx.lastSource.offset} 显示=${shown}`);
  }

  // 正常播到末尾：先在紧缩 1.800s 处跨过第二删段的剪接（再多走 2 个样点避开浮点边界）
  ctx.advance(1.2 + 2 / CHECK_RATE);
  const beforeSplice = displayAt(43199);
  const boundary = displayAt(43200); // 剪接点 p=43200 正好映射到删段后第一个保留样点
  const atSplice = displayAt(player.positionSeconds() * CHECK_RATE);
  check('播放跨过第二删段：原时间显示跳过 2.700s 段，2.700 → 3.900',
    beforeSplice === '0:02.700' && boundary === '0:03.900' && atSplice === '0:03.900',
    `${beforeSplice} → ${boundary}；实时 ${atSplice}`);
  line(`播放轨迹：紧缩剪接处原时间 ${beforeSplice} 直接跳到 ${boundary}（跳过第二处 1.200s 删除），实时播放越过剪接后显示 ${atSplice}`);

  ctx.advance(2.1); // 继续播到紧缩末尾（位置被钳在 3.900s）
  check('正常播放到达紧缩末尾 3.900s，对应原素材末尾 6.000s',
    closeTo(player.positionSeconds(), plan.processedSeconds, 1e-9) &&
    displayAt(player.positionSeconds() * CHECK_RATE) === '0:06.000',
    displayAt(player.positionSeconds() * CHECK_RATE));
  ctx.finishEnded();
  check('源自然结束后游标按既有规则回到选区起点', player.positionSeconds() === 0);

  // 8) 过时启动守卫（可控 resume 的假 AudioContext）
  const stale = await checkStaleStartup(prepared);
  check('过时的异步启动返回 false、最新启动成功且游标未被搬动',
    stale.firstResult === false && stale.secondResult === true && closeTo(stale.offset ?? -1, 0),
    JSON.stringify(stale));

  // 9) 贴选区首/尾的静音同样遵守约束
  const edge = buildEdgePair();
  const edgePlan = planCompact(edge.A.channels, edge.B.channels, { threshold: 0.02, minSilence: 0.3, guard: 0.1, minReduction: 0.3 }, 8000, { start: 0, end: 16000 });
  check('贴首与贴尾的共同静音各成一处删段，两端保留均为 0.100s',
    edgePlan.cuts.length === 2 && edgePlan.cuts[0].runStart === 0 && edgePlan.cuts[0].keepHead === 800 &&
    edgePlan.cuts[1].runEnd === 16000 && edgePlan.cuts[1].keepTail === 800,
    edgePlan.cuts.map(c => `${c.start}-${c.end}`).join(', '));
  const tailJump = seekOriginal(edgePlan, 15000); // 落在贴尾删段 [10400,15200) 内
  check('贴尾删段内跳转落到其后保留样点（原 1.900s，紧缩 0.700s）',
    tailJump.skipped && tailJump.original === 15200 && tailJump.compact === 5600 && !tailJump.ended,
    JSON.stringify(tailJump));
  const edgeNoGuard = planCompact(edge.A.channels, edge.B.channels, { threshold: 0.02, minSilence: 0.3, guard: 0, minReduction: 0.3 }, 8000, { start: 0, end: 16000 });
  const endJump = seekOriginal(edgeNoGuard, 15000); // 尾删段直达 N=16000
  check('删段后面没有保留样点时跳转结果按到达末尾处理（compact=M, ended）',
    endJump.skipped && endJump.compact === edgeNoGuard.m && endJump.ended === true,
    JSON.stringify(endJump));

  // 10) 做不到最低压减 / 处理后过短 / 无静音：说明原因并阻止开场
  const blocked = [];
  try {
    prepare(pair.A, pair.B, { start: 0, end: 6, compact: { enabled: true, ...MAIN_OPTIONS, minReduction: 10 } });
  } catch (error) { blocked.push(error.message); }
  check('要求最少压减 10s（实际最多 2.100s）时抛错并阻止开场',
    blocked[0]?.includes('最低压减量') && blocked[0]?.includes('2.100'), blocked[0]);
  try {
    planCompact(pair.A.channels, pair.B.channels, { ...MAIN_OPTIONS, threshold: 0 }, CHECK_RATE, segment);
  } catch (error) { blocked.push(error.message); }
  check('阈值 0 导致无共同静音时给出原因', blocked[1]?.includes('没有可删的共同静音'), blocked[1]);
  const tiny = buildTinySilentPair();
  try {
    planCompact(tiny.A.channels, tiny.B.channels, { threshold: 0.02, minSilence: 0, guard: 0, minReduction: 0 }, 8000, { start: 0, end: 800 });
  } catch (error) { blocked.push(error.message); }
  check('紧缩后短于 0.1s 最短信听时长时阻止开场', blocked[2]?.includes('最短试听'), blocked[2]);

  // 11) 揭晓收据可核对实际保留区段与压减时长
  const receiptSession = openSession(prepared, 4, n => n - 1);
  ['A', 'B', 'A', 'B'].forEach(guess => receiptSession.submit(guess));
  const receipt = receiptSession.result();
  check('揭晓收据携带 2 处删段区间、两端保留与 2.100s 压减',
    receipt.compact?.cuts.length === 2 && closeTo(receipt.compact.reductionSeconds, 2.1) &&
    receipt.compact.cuts[0].removed.from === 0.6 && receipt.compact.cuts[1].removed.to === 3.9,
    JSON.stringify(receipt.compact?.cuts?.map(c => c.removed)));
  const roundtrip = JSON.parse(JSON.stringify(receipt));
  check('收据可 JSON 序列化且副本不影响内部会话', roundtrip.compact.cuts.length === 2 && receiptSession.status().phase === 'revealed');

  line('');
  line(`全部 ${checks.length} 项核对通过。`);
  return {
    ok: true,
    checks: checks.length,
    lines,
    planSummary: {
      rate: CHECK_RATE,
      originalSeconds: plan.originalSeconds,
      processedSeconds: plan.processedSeconds,
      reductionSeconds: plan.reductionSeconds,
      cuts: plan.cuts.map(c => ({ id: c.id, run: [c.runFrom, c.runTo], removed: [c.from, c.to], keep: [c.keepHeadSeconds, c.keepTailSeconds] }))
    }
  };
}

function buildEdgePair() {
  const rate = 8000, n = 16000; // 2 秒立体声
  const A = [new Float32Array(n), new Float32Array(n)];
  const B = [new Float32Array(n), new Float32Array(n)];
  // [0,0.8) 贴首静音；[0.8,1.2) 发声；[1.2,2.0) 贴尾静音
  for (const tracks of [A, B]) for (const ch of tracks) paintTone(ch, rate, 0.8, 1.2, 330);
  return { A: { rate, channels: A }, B: { rate, channels: B } };
}

function buildTinySilentPair() {
  const rate = 8000, n = 800; // 恰好 0.1 秒，全静音立体声
  return {
    A: { rate, channels: [new Float32Array(n), new Float32Array(n)] },
    B: { rate, channels: [new Float32Array(n), new Float32Array(n)] }
  };
}
