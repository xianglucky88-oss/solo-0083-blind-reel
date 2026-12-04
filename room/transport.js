import { audioBuffer } from './buffer.js';

// WebAudio 试听播放器。A/B/X 三路共用同一条选段游标（以样点计）：
// 同位切换时接上当前实际位置；停止或作答后游标回到选段起点。
//
// 每次启动都带代际令牌：启动是异步的（建 AudioContext、resume、建源），
// 若在样点输出前被停止/取消或被更新的启动取代，其晚到的续体只能退出，
// 不会发声、不会写游标、不会授予任何轮位资格。
export function transport() {
  let context = null, source = null;
  let rate = 0, frames = 0;
  let cursor = 0;              // 已提交的游标（选段样点）
  let anchorTime = 0, anchorOffset = 0;
  let generation = 0;
  let active = null;

  function position() {
    if (!source || !context || rate === 0) return cursor;
    const elapsed = (context.currentTime - anchorTime) * rate;
    return Math.max(0, Math.min(frames, Math.round(anchorOffset + elapsed)));
  }

  function detachSource() {
    if (!source) return;
    source.onended = null;
    try { source.stop(); } catch { /* 源已结束 */ }
    try { source.disconnect(); } catch { /* 已断开 */ }
    source = null;
  }

  function stop(reset = true) {
    generation += 1;
    if (source) {
      if (!reset) cursor = position();
      detachSource();
    }
    if (reset) cursor = 0;
    if (active) { active.cancelled = true; active = null; }
  }

  function abortError() {
    const error = new Error('播放启动已取消');
    error.name = 'AbortError';
    return error;
  }

  function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

  // 新端口：发起一次启动并返回句柄。
  //   handle.started —— start() 已调用（启动已排入音频时钟）
  //   handle.ready   —— 音频时钟确认样点已输出
  //   handle.cancel() / handle.position()
  function request({ tracks, rate: r, offset }) {
    stop(false); // 先提交上一路实际播到的位置并停止它
    const gen = generation;
    const start = Number.isFinite(offset) ? Math.max(0, Math.round(offset)) : cursor;
    cursor = start;

    const handle = { cancelled: false, offset: start, position };
    let resolveStarted, rejectStarted, resolveReady, rejectReady;
    handle.started = new Promise((res, rej) => { resolveStarted = res; rejectStarted = rej; });
    handle.ready = new Promise((res, rej) => { resolveReady = res; rejectReady = rej; });
    // 安全网：调用方通常只 await 其中一个承诺；取消带来的另一个拒绝
    // 不应变成未处理 rejection，实际 await 方仍能正常捕获同一拒绝。
    handle.started.catch(() => {});
    handle.ready.catch(() => {});
    active = handle;

    (async () => {
      try {
        context ??= new AudioContext();
        if (context.state === 'suspended') await context.resume();
        if (handle.cancelled || gen !== generation) throw abortError();
        const buffer = audioBuffer(context, tracks, r);
        rate = r;
        frames = buffer.length;
        let at = start;
        if (at >= frames) { at = 0; cursor = 0; }
        const next = context.createBufferSource();
        next.buffer = buffer;
        next.connect(context.destination);
        anchorTime = context.currentTime;
        anchorOffset = at;
        next.start(anchorTime, at / r);
        source = next;
        next.onended = () => {
          if (source === next) { source = null; cursor = frames; }
          if (active === handle) active = null;
        };
        resolveStarted();
        // 确认音频时钟已走过启动锚点：选段样点确已输出，而非仅发起请求。
        await sleep(24);
        if (handle.cancelled || gen !== generation) {
          // 只回收本启动自己的源；共享 source 可能已属于更新的启动。
          next.onended = null;
          try { next.stop(); } catch { /* 已停止 */ }
          try { next.disconnect(); } catch { /* 已断开 */ }
          throw abortError();
        }
        resolveReady();
      } catch (error) {
        const settled = error.name === 'AbortError' ? abortError() : error;
        rejectStarted(settled);
        rejectReady(settled);
      }
    })();

    handle.cancel = () => {
      if (handle.cancelled) return;
      handle.cancelled = true;
      generation += 1;
      if (active === handle) active = null;
      detachSource();
      const error = abortError();
      rejectStarted(error);
      rejectReady(error);
    };
    return handle;
  }

  // 普通听测沿用的旧接口：返回启动是否成功（保持 Promise<boolean> 契约）。
  async function play(tracks, r) {
    const handle = request({ tracks, rate: r });
    try {
      await handle.started;
      return true;
    } catch (error) {
      if (error.name === 'AbortError') return false;
      throw error;
    }
  }

  return { stop, play, request, position };
}
