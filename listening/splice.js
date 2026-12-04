// 单频带试验素材：仅用原 B 替换该带（含直流/奈奎斯特归属）的频点，
// 负频点按共轭对称位置一并替换，其余频点保持原 A。
// 输入为同一时间区间、同一帧长、逐声道去直流后的 A/B 样点。
import { realDft, realIdft } from './spectrum.js';
import { bandOfBin, negativeBin } from './bands.js';

export function spliceBandChannel(aSamples, bSamples, bands, bandIndex) {
  const n = aSamples.length;
  if (bSamples.length !== n) throw Error('A/B 帧长须一致才能按频点替换');
  const specA = realDft(aSamples), specB = realDft(bSamples);
  const outRe = Float64Array.from(specA.re);
  const outIm = Float64Array.from(specA.im);
  const nyquist = n >> 1;
  for (let bin = 0; bin <= nyquist; bin++) {
    if (bandOfBin(bands, bin) !== bandIndex) continue;
    outRe[bin] = specB.re[bin];
    outIm[bin] = specB.im[bin];
    const mirror = negativeBin(bin, n);
    if (mirror !== bin) {
      outRe[mirror] = specB.re[mirror];
      outIm[mirror] = specB.im[mirror];
    }
  }
  return realIdft(outRe, outIm);
}

export function spliceBand(aChannels, bChannels, bands, bandIndex) {
  if (aChannels.length !== bChannels.length) throw Error('A/B 声道数须一致');
  return aChannels.map((track, channel) =>
    spliceBandChannel(track, bChannels[channel], bands, bandIndex));
}
