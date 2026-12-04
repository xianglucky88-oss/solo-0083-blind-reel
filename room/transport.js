import { audioBuffer } from './buffer.js';
// 单例播放台：A/B/X 与跳转共用同一游标。游标单位为播放缓冲的秒数
// （紧缩模式下缓冲即紧缩轨，其坐标与紧缩样点一一对应）。
export function transport() {
  let context, source = null, anchor = 0, cursor = 0, generation = 0;
  let loaded = null; // 最近一次 play 的 { tracks, rate }，供跳转后重启当前源
  function currentTime() { return context ? context.currentTime : 0; }
  function foldElapsed() {
    if (source) cursor += currentTime() - anchor;
  }
  function killSource() {
    if (!source) return;
    source.onended = null;
    try { source.stop(); } catch { /* 已停止的源忽略 */ }
    source.disconnect();
    source = null;
  }
  function stop(reset = true) {
    generation++;
    foldElapsed();
    killSource();
    if (reset) cursor = 0;
  }
  function launch() {
    const { tracks, rate } = loaded;
    const duration = tracks[0].length / rate;
    if (cursor >= duration) cursor = 0;
    const next = context.createBufferSource();
    next.buffer = audioBuffer(context, tracks, rate);
    next.connect(context.destination);
    anchor = context.currentTime;
    next.start(anchor, cursor);
    source = next;
    source.onended = () => {
      if (source === next) { source = null; cursor = 0; }
    };
  }
  async function play(tracks, rate) {
    stop(false); // 切换源：先把旧源已播放时间折入共用游标，再启动新源
    const request = generation;
    loaded = { tracks, rate };
    context ??= new AudioContext();
    await context.resume();
    // 等待 resume 期间若有更新的启动/停止/跳转，本次启动已过时，不得触碰游标或出声。
    if (request !== generation) return false;
    launch();
    return true;
  }
  // 按播放缓冲秒数跳转。正在播放则在新游标处重启同一源；
  // 跳到末尾则停在末尾（下次播放按既有规则回到选区起点）。
  function seek(seconds) {
    if (!loaded) { cursor = Math.max(0, Number.isFinite(seconds) ? seconds : 0); return 'idle'; }
    const duration = loaded.tracks[0].length / loaded.rate;
    cursor = Math.min(Math.max(Number.isFinite(seconds) ? seconds : 0), duration);
    if (cursor >= duration) {
      generation++;
      killSource();
      return 'end';
    }
    if (source) {
      generation++; // 使任何尚未完成的旧启动失效
      killSource();
      launch();
      return 'seeked';
    }
    return 'idle';
  }
  function positionSeconds() {
    if (!source || !loaded) return cursor;
    const duration = loaded.tracks[0].length / loaded.rate;
    return Math.min(cursor + (context.currentTime - anchor), duration);
  }
  return { stop, play, seek, positionSeconds };
}
