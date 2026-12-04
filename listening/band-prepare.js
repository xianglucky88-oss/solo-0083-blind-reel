// 分带盲听的素材准备：
// 同位裁切 -> 逐声道去直流 -> 离散频点分带 -> 每带生成一个仅替换该带的试验 B
// -> 全部试听版本共用一个受原峰值限制的线性增益。
// 输出样帧数与对齐时间与所选共同试听段完全一致。
import { common } from './compatibility.js';
import { range } from './range.js';
import { clip } from './clip.js';
import { removeOffset } from './baseline.js';
import { defineBands } from './bands.js';
import { spliceBand } from './splice.js';
import { sharedGain } from './shared-gain.js';
import { scale } from './scale.js';

export function prepareBands(a, b, settings) {
  const config = common(a, b);
  const segment = range(settings, config.length, config.rate);
  const baseA = removeOffset(clip(a, segment));
  const baseB = removeOffset(clip(b, segment));
  const frameLength = segment.end - segment.start;
  const bands = defineBands(settings.edges, frameLength);

  const unscaledBands = bands.map(({ band }) => spliceBand(baseA, baseB, bands, band));
  const gain = sharedGain([baseA, baseB, ...unscaledBands]);

  const referenceA = scale(baseA, gain);
  const referenceB = scale(baseB, gain);
  const tracks = unscaledBands.map(channels => scale(channels, gain));
  return {
    rate: config.rate,
    segment,
    frameLength,
    bands,
    gain,
    reference: { A: referenceA, B: referenceB },
    bandsTracks: tracks
  };
}
