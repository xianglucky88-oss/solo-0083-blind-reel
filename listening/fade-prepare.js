import { common } from './compatibility.js';
import { range } from './range.js';
import { clip } from './clip.js';
import { removeOffset } from './baseline.js';
import { measure } from './measure.js';
import { scale } from './scale.js';
import { TARGET_RMS, SILENCE_RMS, PEAK_HEADROOM } from './policy.js';
import { parseRatios } from './fade-ratios.js';

function mixTracks(a, b, ratio) {
  return a.map((track, channel) => {
    const other = b[channel];
    return Float32Array.from(track, (value, index) => ratio * other[index] + (1 - ratio) * value);
  });
}

function measureChannels(tracks) {
  return tracks.map(track => measure([track]));
}

// 全部候选档共用同一个尽可能高的目标 RMS：不超过原目标，
// 且不给任何一档的任一声道造成超出原上限的峰值。
function commonTarget(tiers) {
  // 先做静音检查：任一档任一侧任一声道静音都拒绝开场（pooled 检查兜单路整体静音）。
  for (const tier of tiers) {
    for (const side of ['A', 'B']) {
      if (tier.measured[side].rms < SILENCE_RMS) throw Error('某档至少有一路静音，无法匹配电平，拒绝开场');
      for (const channel of tier.channels[side]) {
        if (channel.rms < SILENCE_RMS) throw Error('某档至少有一个声道静音，无法匹配电平，拒绝开场');
      }
    }
  }
  // 通过静音检查后 peak 必为正；选全部候选档共用的、尽可能高的目标 RMS。
  let target = TARGET_RMS;
  for (const tier of tiers) {
    for (const side of ['A', 'B']) {
      target = Math.min(target, PEAK_HEADROOM * tier.measured[side].rms / tier.measured[side].peak);
      tier.channels[side].forEach(channel => {
        target = Math.min(target, PEAK_HEADROOM * channel.rms / channel.peak);
      });
    }
  }
  return target;
}

export function prepareFade(a, b, settings) {
  const config = common(a, b);
  const segment = range(settings, config.length, config.rate);
  const ratios = parseRatios(settings.ratios);
  const budget = Number(settings.budget);
  if (!Number.isInteger(budget) || budget < 1 || budget > ratios.length) {
    throw Error('探索块数预算须为不超过档位数的正整数');
  }
  const pureA = removeOffset(clip(a, segment));
  const pureB = removeOffset(clip(b, segment));
  const tiers = ratios.map(ratio => {
    // 混合的那路当 B，另一边仍用 A；两路按原规则去直流。
    const mixed = removeOffset(mixTracks(pureA, pureB, ratio));
    const measured = { A: measure(pureA), B: measure(mixed) };
    return {
      ratio,
      sources: { A: pureA, B: mixed },
      measured,
      channels: { A: measureChannels(pureA), B: measureChannels(mixed) }
    };
  });
  const target = commonTarget(tiers);
  for (const tier of tiers) {
    tier.applied = { A: target / tier.measured.A.rms, B: target / tier.measured.B.rms };
    tier.tracks = {
      A: scale(tier.sources.A, tier.applied.A),
      B: scale(tier.sources.B, tier.applied.B)
    };
  }
  return {
    mode: 'fade',
    rate: config.rate,
    segment,
    ratios,
    budget,
    target,
    tiers: tiers.map(({ ratio, measured, channels, applied, tracks }) => ({ ratio, measured, channels, applied, tracks }))
  };
}
