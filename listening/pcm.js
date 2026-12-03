import { MAX_DURATION } from './policy.js';
export function pcm(view, data, { channels, rate, frameBytes }) {
  if (!data || data.size < frameBytes || data.size % frameBytes) throw Error('PCM 样帧不完整');
  const length = data.size / frameBytes;
  if (length > rate * MAX_DURATION) throw Error(`每条音频不得超过 ${MAX_DURATION} 秒`);
  return Array.from({ length: channels }, (_, c) => Float32Array.from({ length }, (_, i) => view.getInt16(data.start + i * frameBytes + c * 2, true) / 32768));
}
