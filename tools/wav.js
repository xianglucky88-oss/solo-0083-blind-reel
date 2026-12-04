import { writeFile } from 'node:fs/promises';

// 无依赖的 PCM16 WAV 编码器（与 listening/format.js 的 PCM16 契约一致）。
// channels: Float32Array[]，所有声道等长；支持单声道或立体声。
export function encodePcm16Wav(rate, channels) {
  const channelCount = channels.length;
  const frameCount = channels[0].length;
  const dataBytes = frameCount * channelCount * 2;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // PCM fmt 块大小
  buffer.writeUInt16LE(1, 20); //  PCM
  buffer.writeUInt16LE(channelCount, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * channelCount * 2, 28);
  buffer.writeUInt16LE(channelCount * 2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let frame = 0; frame < frameCount; frame++) {
    for (let channel = 0; channel < channelCount; channel++) {
      let sample = channels[channel][frame];
      if (!Number.isFinite(sample)) throw Error('WAV 编码遇到非有限样点');
      sample = Math.max(-1, Math.min(1, sample));
      buffer.writeInt16LE(Math.round(sample * 32767), offset);
      offset += 2;
    }
  }
  return buffer;
}

export async function writePcm16Wav(path, rate, channels) {
  await writeFile(path, encodePcm16Wav(rate, channels));
}
