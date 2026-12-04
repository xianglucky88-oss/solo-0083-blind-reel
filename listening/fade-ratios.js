import { FADE_MIN_TIERS, FADE_MAX_TIERS } from './fade-policy.js';
// 开场前锁定由弱到强的混合比例：每档以该比例取原选段 B、余下比例取同位 A。
export function parseRatios(input) {
  if (!Array.isArray(input) || !input.length) throw Error('渐弱开场需要至少一档混合比例');
  const ratios = input.map(value => Number(value));
  if (ratios.length < FADE_MIN_TIERS || ratios.length > FADE_MAX_TIERS) {
    throw Error(`渐弱档位数须在 ${FADE_MIN_TIERS} 到 ${FADE_MAX_TIERS} 档之间`);
  }
  if (!ratios.every(Number.isFinite) || ratios.some(ratio => ratio <= 0 || ratio >= 1)) {
    throw Error('每档混合比例须为开区间 (0,1) 内的数值');
  }
  const sorted = [...ratios].sort((x, y) => x - y);
  if (sorted.some((ratio, index) => index && ratio === sorted[index - 1])) {
    throw Error('混合比例不得重复，锁定顺序须由弱到强');
  }
  return sorted;
}
