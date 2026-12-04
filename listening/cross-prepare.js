import { common } from './compatibility.js';
import { range } from './range.js';
import { CROSS_CONDITIONS } from './cross-design.js';

// 现有 WAV 管线把 PCM16 按 /32768 解码到 [-1, 1]，故“原上限”即满刻度 1.0。
export const FULL_SCALE_CEILING = 1;
const PEAK_EPSILON = 1e-7;

function peakOf(track) {
  let peak = 0;
  for (const sample of track) {
    const magnitude = Math.abs(sample);
    if (magnitude > peak) peak = magnitude;
  }
  return peak;
}

// 单条原声道独立去直流，返回去均值后的新数组、被减去的均值与去直流后峰值。
function removeDc(track) {
  let sum = 0;
  for (const sample of track) sum += sample;
  const mean = sum / track.length;
  const centered = new Float32Array(track.length);
  let peak = 0;
  for (let i = 0; i < track.length; i++) {
    const value = track[i] - mean;
    centered[i] = value;
    const magnitude = Math.abs(value);
    if (magnitude > peak) peak = magnitude;
  }
  return { track: centered, mean, peak };
}

// 输入为 wave() 的产物：两份采样率相同、均为立体声的素材 { rate, channels: [L, R] }。
// 共同选段按同一实际样点范围裁切；四条原声道分别去直流；四条只共用一个增益，
// 增益只衰减不提升（g <= 1），使四条中最高峰不超过原上限（满刻度 1.0）。
export function prepareCross(a, b, settings) {
  const config = common(a, b);
  if (config.channels !== 2) throw Error('交叉实验需要两份立体声 WAV（每条都含左右原声道）');
  const segment = range(settings, config.length, config.rate);
  const length = segment.end - segment.start;

  const raw = {
    A: { L: a.channels[0].slice(segment.start, segment.end), R: a.channels[1].slice(segment.start, segment.end) },
    B: { L: b.channels[0].slice(segment.start, segment.end), R: b.channels[1].slice(segment.start, segment.end) }
  };

  const dcTracks = { A: {}, B: {} };
  const channelInfo = {};
  for (const material of ['A', 'B']) {
    for (const side of ['L', 'R']) {
      const removed = removeDc(raw[material][side]);
      dcTracks[material][side] = removed.track;
      channelInfo[`${material}.${side}`] = {
        material, side,
        dcMean: removed.mean,
        peakAfterDc: removed.peak
      };
    }
  }

  let globalPeakAfterDc = 0;
  for (const material of ['A', 'B']) {
    for (const side of ['L', 'R']) {
      globalPeakAfterDc = Math.max(globalPeakAfterDc, channelInfo[`${material}.${side}`].peakAfterDc);
    }
  }
  if (!(globalPeakAfterDc > 0)) throw Error('所选共同片段的四条声道均为静音，无法进行交叉实验');

  // 四条一起只用这一个增益：若去直流后已有峰值触及上限则 g=1，否则按上限/全局峰值衰减。
  const gain = Math.min(1, FULL_SCALE_CEILING / globalPeakAfterDc);

  const shared = { A: {}, B: {} };
  let peakAfterGain = 0;
  for (const material of ['A', 'B']) {
    for (const side of ['L', 'R']) {
      const scaled = new Float32Array(length);
      const source = dcTracks[material][side];
      for (let i = 0; i < length; i++) scaled[i] = source[i] * gain;
      shared[material][side] = scaled;
      const peak = peakOf(scaled);
      channelInfo[`${material}.${side}`].gain = gain;
      channelInfo[`${material}.${side}`].peakAfterGain = peak;
      peakAfterGain = Math.max(peakAfterGain, peak);
    }
  }
  if (peakAfterGain > FULL_SCALE_CEILING + PEAK_EPSILON) {
    throw Error('共用增益后最高峰超过原上限，设计中止');
  }

  // 四个条件：把某一份素材的某一原声道送到指定输出耳，另一输出声道恒为零。
  const conditions = CROSS_CONDITIONS.map(condition => {
    const earIndex = condition.earSide === 'L' ? 0 : 1;
    const route = sourceChannel => {
      const stereo = [new Float32Array(length), new Float32Array(length)];
      stereo[earIndex] = sourceChannel; // 另一路保持全零
      return stereo;
    };
    return {
      ...condition,
      length,
      tracks: {
        A: route(shared.A[condition.origSide]),
        B: route(shared.B[condition.origSide])
      }
    };
  });
  const conditionById = Object.fromEntries(conditions.map(condition => [condition.id, condition]));

  const routing = CROSS_CONDITIONS.map(condition => ({
    conditionId: condition.id,
    label: condition.label,
    sourceMaterialSide: `${condition.origSide} 原声道（A/B 分别取两份素材）`,
    nonzeroOutputChannel: condition.earSide === 'L' ? '输出左耳' : '输出右耳',
    silentOutputChannel: condition.earSide === 'L' ? '输出右耳（全零）' : '输出左耳（全零）'
  }));

  return {
    kind: 'cross-prepared',
    rate: config.rate,
    segment,
    length,
    ceiling: FULL_SCALE_CEILING,
    gain,
    gainRule: 'g = min(1, 1 / max(四条去直流声道峰值))；四条共用，只衰减不提升',
    globalPeakAfterDc,
    peakAfterGain,
    channels: shared,
    channelInfo,
    conditions,
    conditionById,
    preparation: {
      rate: config.rate,
      segment: { startSample: segment.start, endSample: segment.end },
      startSeconds: segment.start / config.rate,
      endSeconds: segment.end / config.rate,
      durationSeconds: length / config.rate,
      ceiling: FULL_SCALE_CEILING,
      ceilingMeaning: 'PCM16 满刻度归一化上限 1.0（整数 32768）',
      gain,
      gainRule: '四条原声道去直流后共用同一个增益，必要时衰减，最高峰不超过原上限',
      globalPeakAfterDc,
      peakAfterGain,
      channels: channelInfo,
      routing
    }
  };
}
