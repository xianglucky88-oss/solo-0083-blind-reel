import { sections } from './sections.js';
import { format } from './format.js';
import { pcm } from './pcm.js';
export function wave(buffer) {
  const { view, chunks } = sections(buffer);
  const config = format(view, chunks.get('fmt '));
  return { rate: config.rate, channels: pcm(view, chunks.get('data'), config) };
}
