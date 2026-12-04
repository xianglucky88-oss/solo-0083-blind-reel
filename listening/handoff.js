// 设备切换的冻结/连接/续播状态机（框架无关，可在 Node 中用模拟音频图核对）。
//
// 时间基准：共同选段从零开始的秒数。冻结时以旧播放图“最后一个实际渲染的
// 样点”为准记录 anchor；新播放图从该位置之后第一个可播样点续上：
//     q = floor(anchorSeconds * newRate) + 1
// 因此实际位置与锚点的误差至多一个新设备采样间隔（1/newRate 秒）。
// 连接过程中只改状态与待选源，墙钟时间永远不参与位置推进。

import { resampleTracks } from './resample.js';

export const SOURCES = ['A', 'B', 'X'];

// 锚点时间之后的第一个可播样点下标（严格在后）。
export function resumeSampleAfter(anchorSeconds, rate) {
  return Math.floor(Number(anchorSeconds) * rate) + 1;
}

// 续播样点 q 相对锚点的实际时间误差（秒）。
export function resumeErrorSeconds(anchorSeconds, q, rate) {
  return Math.abs(q / rate - anchorSeconds);
}

function offsetFor(anchor, anchorAfter, rate, length) {
  let q = anchorAfter ? resumeSampleAfter(anchor, rate) : Math.round(anchor * rate);
  if (!Number.isFinite(q)) q = 0;
  if (q >= length) q = Math.max(0, length - 1); // 已到选段末尾：只余最后一个样点
  if (q < 0) q = 0;
  return q;
}

export function createHandoffController({ prepared, resolveTracks, createGraph, onState }) {
  if (!prepared || !(prepared.rate > 0) || !prepared.tracks) {
    throw Error('缺少已制备的试听素材');
  }
  if (typeof resolveTracks !== 'function') throw Error('缺少试听源解析函数');
  if (typeof createGraph !== 'function') throw Error('缺少音频连接工厂');

  const canonicalRate = prepared.rate;
  let graph = null;          // 当前音频图端口
  let token = 0;             // 连接代际：作废旧图的迟到通知
  let phase = 'ready';       // ready | live | frozen | connecting | idle
  let anchor = 0;            // 选段内时间（秒）
  let anchorAfter = false;   // anchor 是否为“最后渲染样点”，需要严格后移一格
  let choice = null;         // 当前新连接上正在响的源
  let frozenChoice = null;   // 冻结瞬间正在试听的源（无声音时为 null）
  let pending = null;        // 冻结/连接期间最后一次选择（A/B/X，后者覆盖）
  let lastError = null;
  let attempts = 0;
  let connectionRate = null;
  let lastResult = null;
  let disposed = false;
  let playInFlight = null; // 正在起播的试听操作；冻结前先等它落定，避免拆除半成品图

  function snapshot() {
    return Object.freeze({
      phase,
      handoffPending: phase === 'frozen' || phase === 'connecting',
      connected: phase === 'live',
      anchor,
      anchorAfter,
      choice,
      frozenChoice,
      pending,
      lastError,
      attempts,
      rate: connectionRate,
      lastResult
    });
  }
  function emit() {
    onState?.(snapshot());
  }

  function handleEnded(myToken, owner) {
    // 旧连接迟到的结束通知一律丢弃；只有当前图的自然结束才回到选段起点。
    if (disposed || myToken !== token || graph !== owner) return;
    choice = null;
    anchor = 0;
    anchorAfter = false;
    emit();
  }

  function attachEvents(owner, myToken) {
    // Graph 端口可选 onEvent：{type:'play'|'ended'}。所有回调都过代际守卫，
    // 因此旧连接故意迟到的播放/结束通知不会改动新连接状态。
    owner.onEvent?.(event => {
      if (disposed || myToken !== token || graph !== owner) return;
      if (event?.type === 'ended') handleEnded(myToken, owner);
      // 'play' 通知仅作连接确认；状态以 connect/select 的 await 结果为准。
    });
  }

  // 在指定图上按当前位置播放某个已解析的源；轨道会按该图实际采样率统一重采样。
  async function renderOnGraph(owner, chosen) {
    const tracks = resolveTracks(chosen);
    if (!Array.isArray(tracks) || tracks.length === 0) throw Error('试听源没有可用声道');
    const rendered = resampleTracks(tracks, canonicalRate, owner.rate);
    const length = rendered[0].length;
    const q = offsetFor(anchor, anchorAfter, owner.rate, length);
    await owner.play(rendered, { offsetSamples: q });
    return { rendered, q };
  }

  async function openGraphAndPlay(chosen) {
    const owner = await createGraph(); // 新音频上下文：实际采样率由 owner.rate 给出
    if (disposed) {
      await owner.close?.();
      throw Error('本场听测已结束');
    }
    graph = owner;
    connectionRate = owner.rate;
    const myToken = token;
    attachEvents(owner, myToken);
    const { q } = await renderOnGraph(owner, chosen);
    return { owner, q };
  }

  // 试听按钮：连接未完成时只登记选择，最后一次选择在成功连接后响起。
  function select(next) {
    if (!SOURCES.includes(next)) throw Error('未知试听源');
    if (disposed) throw Error('本场听测已结束');
    if (phase === 'frozen' || phase === 'connecting') {
      pending = next;
      lastError = null;
      emit();
      return Promise.resolve({ queued: true, choice: pending, snapshot: snapshot() });
    }
    const operation = playImmediately(next);
    playInFlight = operation.catch(() => {});
    return operation;
  }

  async function playImmediately(next) {
    try {
      lastError = null;
      // 同位切换：先取当前图最后实际渲染样点，再在同一设备网格上续接。
      if (graph && choice !== null) {
        const p = graph.lastRenderedSample?.() ?? 0;
        anchor = p / graph.rate;
        anchorAfter = true;
      }
      let owner = graph;
      if (!owner) ({ owner } = await openGraphAndPlay(next));
      else await renderOnGraph(owner, next);
      choice = next;
      pending = null;
      frozenChoice = null;
      phase = 'live';
      lastResult = { ok: true, choice: next, rate: connectionRate };
      emit();
      return { ...lastResult, snapshot: snapshot() };
    } catch (error) {
      lastError = error?.message || '试听连接失败';
      emit();
      return { ok: false, error: lastError, snapshot: snapshot() };
    }
  }

  // 冻结：抓取旧图最后实际渲染位置并拆除旧连接；位置从此固定。
  async function freeze() {
    if (disposed) throw Error('本场听测已结束');
    if (phase === 'connecting') throw Error('新输出正在连接，请稍候');
    if (phase === 'frozen') return snapshot();
    // 若一次同位试听正在起播（含重采样），等它落定再抓取位置。
    if (playInFlight) { try { await playInFlight; } catch { /* 起播失败会落在状态里 */ } }

    const old = graph;
    if (old && choice !== null) {
      const p = old.lastRenderedSample?.() ?? 0;
      anchor = p / old.rate; // 以共同选段从零开始的时间计算
      anchorAfter = true;
      frozenChoice = choice; // 保住这轮听到的那一路
    } else {
      // 冻结时没有正在试听的声音：不自动续声，之后也保持静音直到有新选择。
      frozenChoice = null;
    }
    pending = null;
    choice = null;
    token += 1; // 使旧图任何迟到的播放/结束通知失效
    graph = null;
    phase = 'frozen';
    lastError = null;
    emit();
    if (old) {
      try { await old.close?.(); } catch { /* 关闭失败不影响已冻结的位置 */ }
    }
    emit();
    return snapshot();
  }

  // 连接新输出（首次或失败后重试）。失败时 anchor 原样保留，可再次重试。
  async function connect() {
    if (disposed) throw Error('本场听测已结束');
    if (phase === 'connecting') return { ok: false, busy: true, snapshot: snapshot() };
    attempts += 1;
    lastError = null;
    phase = 'connecting';
    emit();

    let owner;
    try {
      owner = await createGraph();
    } catch (error) {
      phase = 'frozen';
      lastError = error?.message || '新输出连接失败';
      emit();
      return { ok: false, error: lastError, attempts, snapshot: snapshot() };
    }

    try {
      graph = owner;
      connectionRate = owner.rate;
      const myToken = token;
      attachEvents(owner, myToken);
      // 连接期间的最后一次选择优先；没有新选择时沿用冻结前的试听路；
      // 冻结时本就无声且未作选择，则 chosen=null：连上也保持静音。
      const chosen = pending ?? frozenChoice;
      let q = null;
      if (chosen) {
        ({ q } = await renderOnGraph(owner, chosen));
        choice = chosen;
      } else {
        choice = null;
      }
      pending = null;
      frozenChoice = null;
      phase = 'live';
      lastResult = { ok: true, choice, rate: owner.rate, offsetSamples: q, attempts };
      emit();
      return { ...lastResult, snapshot: snapshot() };
    } catch (error) {
      // 图已建好但起播失败：拆除半成品连接，仍停在同一位置。
      try { await owner.close?.(); } catch { /* 忽略 */ }
      if (graph === owner) graph = null;
      phase = 'frozen';
      lastError = error?.message || '新输出播放失败';
      emit();
      return { ok: false, error: lastError, attempts, snapshot: snapshot() };
    }
  }

  // 用户主动“停止并回到片段开头”。
  function stop() {
    const owner = graph;
    if (owner) {
      try { owner.stopSource?.(); } catch { /* 忽略 */ }
    }
    choice = null;
    pending = null;
    frozenChoice = null;
    anchor = 0;
    anchorAfter = false;
    if (phase === 'live' || phase === 'ready') phase = graph ? 'live' : 'ready';
    emit();
    return snapshot();
  }

  // 作答推进到下一轮：停声并把游标归零，但保留已连接的输出设备。
  function resetRound() {
    stop();
    return snapshot();
  }

  async function dispose() {
    if (disposed) return;
    disposed = true;
    token += 1;
    const owner = graph;
    graph = null;
    phase = 'idle';
    emit();
    if (owner) {
      try { owner.stopSource?.(); } catch { /* 忽略 */ }
      try { await owner.close?.(); } catch { /* 忽略 */ }
    }
  }

  return Object.freeze({
    select, freeze, connect, stop, resetRound, dispose, snapshot,
    get state() { return snapshot(); }
  });
}
