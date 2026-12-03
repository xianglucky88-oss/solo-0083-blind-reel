export function range(settings, limit, rate) {
  if (![settings.start, settings.end].every(Number.isFinite)) throw Error('试听起止秒数需要有效数值');
  const start = Math.round(settings.start * rate), end = Math.round(settings.end * rate);
  if (start < 0 || end > limit || end - start < rate / 10) throw Error('范围须在两条素材的共同长度内，且至少 0.1 秒');
  return { start, end };
}
