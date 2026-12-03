export function common(a, b) {
  if (a.rate !== b.rate || a.channels.length !== b.channels.length) throw Error('A/B 的采样率和声道数必须相同');
  return { rate: a.rate, channels: a.channels.length, length: Math.min(a.channels[0].length, b.channels[0].length) };
}
