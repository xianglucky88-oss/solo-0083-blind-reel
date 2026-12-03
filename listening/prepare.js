import { common } from './compatibility.js';
import { range } from './range.js';
import { clip } from './clip.js';
import { removeOffset } from './baseline.js';
import { measure } from './measure.js';
import { gains } from './gains.js';
import { scale } from './scale.js';
export function prepare(a, b, settings) {
  const config = common(a, b);
  const segment = range(settings, config.length, config.rate);
  const left = removeOffset(clip(a, segment)), right = removeOffset(clip(b, segment));
  const measured = { A: measure(left), B: measure(right) };
  const applied = gains(measured.A, measured.B);
  return { rate: config.rate, segment, tracks: { A: scale(left, applied.A), B: scale(right, applied.B) }, measured, applied };
}
