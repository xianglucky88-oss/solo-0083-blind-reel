const CHOICES = ['A', 'B', 'X'];
function minimums(value) {
  if (typeof value === 'number') return { A: value, B: value, X: value };
  if (value && typeof value === 'object') return Object.fromEntries(CHOICES.map(choice => [choice, value[choice] ?? 0]));
  throw Error('最低试听覆盖须以毫秒指定');
}
function addSpan(spans, from, to) {
  let start = from, end = to, placed = false;
  const merged = [];
  for (const [left, right] of spans) {
    if (right < start) merged.push([left, right]);
    else if (left > end) {
      if (!placed) { merged.push([start, end]); placed = true; }
      merged.push([left, right]);
    } else { start = Math.min(start, left); end = Math.max(end, right); }
  }
  if (!placed) merged.push([start, end]);
  return merged;
}
export function coverage(rate, length, minimum) {
  if (!Number.isFinite(rate) || rate <= 0) throw Error('采样率无效');
  if (!Number.isInteger(length) || length <= 0) throw Error('共同选段长度无效');
  const requested = minimums(minimum), required = {};
  for (const choice of CHOICES) {
    const ms = requested[choice];
    if (!Number.isFinite(ms) || ms < 0) throw Error('最低试听毫秒须为非负数');
    const raw = ms * rate / 1000;
    if (raw > length) throw Error('任一路最低试听覆盖不得超过共同选段');
    required[choice] = { ms, frames: Math.ceil(raw) };
  }
  const spans = { A: [], B: [], X: [] };
  let sealed = false;
  function measure(choice) {
    const frames = spans[choice].reduce((total, [left, right]) => total + right - left, 0);
    return { frames, ms: frames / rate * 1000, requiredMs: required[choice].ms, met: frames >= required[choice].frames };
  }
  function snapshot() {
    return Object.freeze(Object.fromEntries(CHOICES.map(choice => [choice, Object.freeze(measure(choice))])));
  }
  return Object.freeze({
    rate,
    length,
    mark(choice, from, to) {
      if (sealed) return false;
      if (!CHOICES.includes(choice)) throw Error('未知试听源');
      if (!Number.isFinite(from) || !Number.isFinite(to)) throw Error('试听输出区间无效');
      const start = Math.max(0, Math.floor(from)), end = Math.min(length, Math.ceil(to));
      if (start >= end) return false;
      spans[choice] = addSpan(spans[choice], start, end);
      return true;
    },
    read() { return snapshot(); },
    ready() { return CHOICES.every(choice => measure(choice).met); },
    sealed: () => sealed,
    seal() {
      sealed = true;
      return snapshot();
    }
  });
}
