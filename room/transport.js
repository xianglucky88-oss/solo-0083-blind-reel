// 浏览器输出图端口：每次“连接新输出”都新建一个 AudioContext（跟随切换后的
// 系统输出设备），并以 context.sampleRate 这一实际采样率建立播放缓冲；
// 轨道已由 listening/resample.js 按该率统一带宽、声道顺序与时间基。
//
// 实现 listening/handoff.js 约定的 Graph 端口：
//   rate / onEvent(cb) / play(tracks,{offsetSamples}) /
//   lastRenderedSample() / stopSource() / close()

export async function createDeviceGraph() {
  const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Ctor) throw Error('当前浏览器不支持 Web Audio，无法连接输出设备');

  // 不指定 sampleRate：由新设备上下文给出实际采样率（可能是 16/44.1/48/96 kHz）。
  const context = new Ctor();
  if (context.state === 'suspended') {
    try { await context.resume(); } catch { /* 点击手势内通常可恢复 */ }
  }

  let current = null; // { source, startAt, offsetSamples, length }
  let emit = null;
  let closed = false;

  function detachCurrent() {
    if (!current) return;
    const { source } = current;
    current = null;
    try { source.onended = null; } catch { /* 已分离 */ }
    try { source.stop(); } catch { /* 未启动或已停止 */ }
    try { source.disconnect(); } catch { /* 已断开 */ }
  }

  const graph = {
    kind: 'webaudio',
    get rate() { return context.sampleRate; },

    onEvent(callback) { emit = callback; },

    async play(tracks, { offsetSamples = 0 } = {}) {
      if (closed) throw Error('音频连接已关闭');
      if (!Array.isArray(tracks) || tracks.length === 0) throw Error('试听源没有可用声道');
      detachCurrent();

      // 缓冲采样率必须是新上下文的实际采样率；tracks 已按此率重采样。
      const buffer = context.createBuffer(tracks.length, tracks[0].length, context.sampleRate);
      tracks.forEach((track, channel) => buffer.copyToChannel(track, channel));

      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);

      const offsetSeconds = Math.min(
        Math.max(0, offsetSamples / context.sampleRate),
        Math.max(0, buffer.duration - 1e-6)
      );
      const startAt = context.currentTime + 0.015; // 留一个渲染量子的启动余量
      current = { source, startAt, offsetSamples, length: buffer.length };

      source.onended = () => {
        if (current && current.source === source) current = null;
        try { source.disconnect(); } catch { /* 忽略 */ }
        emit?.({ type: 'ended', at: context.currentTime });
      };

      source.start(startAt, offsetSeconds);
      // 播放通知（启动确认）；控制器以 await play 的结果为准，此通知仅作事件。
      queueMicrotask(() => emit?.({ type: 'play', at: context.currentTime }));
      return { started: true };
    },

    // 以上下文时间基估算最后实际渲染样点（浏览器不直接暴露渲染指针；
    // 确定性的样点级核算由 listening/handoff.js 在测试图上完成）。
    lastRenderedSample() {
      if (!current) return 0;
      const elapsed = Math.max(0, context.currentTime - current.startAt);
      const rendered = current.offsetSamples + Math.floor(elapsed * context.sampleRate);
      return Math.max(0, Math.min(current.length - 1, rendered));
    },

    stopSource() { detachCurrent(); },

    async close() {
      if (closed) return;
      closed = true;
      detachCurrent();
      try { await context.close(); } catch { /* 重复关闭 */ }
    }
  };
  return graph;
}
