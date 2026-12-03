import { idAt } from './chunk-id.js';
export function sections(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 12 || idAt(view, 0) !== 'RIFF' || idAt(view, 8) !== 'WAVE') throw Error('素材须为 RIFF/WAVE');
  const end = view.getUint32(4, true) + 8;
  if (end < 12 || end > view.byteLength) throw Error('音频数据不完整');
  const chunks = new Map();
  let cursor = 12;
  while (cursor + 8 <= end) {
    const name = idAt(view, cursor);
    const size = view.getUint32(cursor + 4, true);
    const start = cursor + 8;
    cursor = start + size + size % 2;
    if (cursor > end) throw Error('音频块越界');
    if (chunks.has(name) && ['fmt ', 'data'].includes(name)) throw Error('素材格式或数据块重复');
    chunks.set(name, { start, size });
  }
  if (cursor !== end) throw Error('音频块记录不完整');
  return { view, chunks };
}
