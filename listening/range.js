export function sampleBounds(settings, rate) {
  return { start: Math.round(settings.start * rate), end: Math.round(settings.end * rate) };
}

export function range(settings, limit, rate) {
  if (![settings.start, settings.end].every(Number.isFinite)) throw Error('试听起止秒数需要有效数值');
  const { start, end } = sampleBounds(settings, rate);
  if (start < 0 || end > limit || end - start < rate / 10) throw Error('范围须在两条素材的共同长度内，且至少 0.1 秒');
  return { start, end };
}

// 校验选段沿用正式选段的实际样点数，只另选起点。
export function matchingRange(startSeconds, sampleCount, limit, rate) {
  if (!Number.isFinite(startSeconds)) throw Error('校验起点秒数需要有效数值');
  const start = Math.round(startSeconds * rate);
  const end = start + sampleCount;
  if (start < 0 || end > limit) throw Error('校验选段与正式选段样点数相同，但起点超出对照素材共同长度，请重选校验起点');
  return { start, end };
}
