// 测试用确定性音频图：精确记录“实际渲染样点”，并允许脚本化失败与迟到通知。
// 它实现 listening/handoff.js 约定的 Graph 端口：
//   rate / play(tracks,{offsetSamples}) / lastRenderedSample() /
//   stopSource() / close() / onEvent(cb) / emitEvent(type)

export function createMockGraph({ rate = 16000, label = 'mock' } = {}) {
  let buffer = null; // 已按 rate 重采样的声道数组
  let offsetSamples = 0;
  let renderedCount = 0;
  let listener = null;
  let closed = false;

  const graph = {
    kind: 'mock',
    label,
    rate,
    get closed() { return closed; },
    get buffer() { return buffer; },
    get offsetSamples() { return offsetSamples; },
    get renderedCount() { return renderedCount; },

    onEvent(callback) { listener = callback; },

    // 测试脚本投递事件（可在 close 之后投递，模拟迟到的播放/结束通知）。
    emitEvent(type) {
      if (typeof listener === 'function') listener({ type, at: Date.now() });
    },

    async play(tracks, { offsetSamples: offset = 0 } = {}) {
      if (closed) throw new Error(`${label}: 图已关闭，不能播放`);
      if (!Array.isArray(tracks) || tracks.length === 0) throw new Error(`${label}: 缺少轨道`);
      buffer = tracks;
      offsetSamples = offset;
      renderedCount = 0;
      return { started: true };
    },

    // 推进虚拟渲染时钟 n 个样点，返回最后实际渲染的样点下标（缓冲区内绝对下标）。
    advance(n) {
      if (!buffer) throw new Error(`${label}: 尚未播放`);
      renderedCount += n;
      return graph.lastRenderedSample();
    },

    lastRenderedSample() {
      if (!buffer) return 0;
      const length = buffer[0].length;
      if (renderedCount <= 0) return Math.max(0, offsetSamples - 1);
      return Math.min(length - 1, offsetSamples + renderedCount - 1);
    },

    stopSource() {
      buffer = null;
      renderedCount = 0;
    },

    async close() {
      closed = true;
      // 故意保留 buffer 与 listener：测试仍可投递迟到通知并核对其被丢弃。
    }
  };
  return graph;
}

// 按脚本依次返回图或抛出错误的工厂；step 形如 { graph } 或 { error }。
export function scriptedGraphFactory(script) {
  const queue = [...script];
  const calls = [];
  const factory = async () => {
    const step = queue.shift();
    calls.push(step ? (step.error ? { error: step.error.message } : { graph: step.graph?.label ?? 'graph' }) : { exhausted: true });
    if (!step) throw new Error('模拟工厂脚本已耗尽');
    if (step.error) throw step.error;
    return step.graph;
  };
  return { factory, calls, remaining: () => queue.length };
}

// 确定性伪随机队列：openSession(prepared, count, random) 注入用。
export function scriptedRandom(values) {
  const queue = [...values];
  return () => {
    if (queue.length === 0) throw new Error('随机脚本队列已耗尽');
    return queue.shift();
  };
}
