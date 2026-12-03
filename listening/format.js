import { MIN_RATE, MAX_RATE } from './policy.js';
export function format(view, section) {
  if (!section || section.size < 16) throw Error('找不到完整的音频格式块');
  const i = section.start;
  const type = view.getUint16(i, true), channels = view.getUint16(i + 2, true), rate = view.getUint32(i + 4, true);
  const frameBytes = channels * 2;
  if (type !== 1 || ![1, 2].includes(channels) || rate < MIN_RATE || rate > MAX_RATE || view.getUint16(i + 12, true) !== frameBytes || view.getUint32(i + 8, true) !== rate * frameBytes || view.getUint16(i + 14, true) !== 16) throw Error('支持 8–96 kHz 单声道或双声道 PCM16 WAV');
  return { channels, rate, frameBytes };
}
