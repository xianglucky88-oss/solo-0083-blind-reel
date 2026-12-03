import { demoTone } from './demo-tone.js';
export function sample() {
  const rate = 24000;
  return [0, 1].map(variant => ({ rate, channels: [demoTone(rate, variant)] }));
}
