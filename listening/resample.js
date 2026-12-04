// 带宽受控的重采样：输出网格的第 m 个样点严格对应输入时间
// m * fromRate / toRate，因此续播位置可以用秒/样点精确核算。
//
// 降采样时先按 min(from,to)/2 Hz 设计抗混叠低通（Kaiser 窗 sinc），
// 把新带宽之外的分量压制在折叠进可听频带之前；升采样/同率重建走同一
// 插值核（同率时等价于从原制备素材逐样点重建）。每个分数相位的系数按
// 直流增益归一，保证 prepare() 已做好的等 RMS 电平匹配不被重采样改变。

export const DEFAULT_HALF_TAPS = 128; // 每侧 128 抽头，共 257
export const DEFAULT_KAISER_BETA = 9; // 阻带衰减远高于 45 dB 要求

export function kaiserWindow(size, beta) {
  const window = new Float64Array(size);
  const besselI0 = x => {
    let sum = 1;
    let term = 1;
    const quarter = (x * x) / 4;
    for (let k = 1; k < 80; k++) {
      term *= quarter / (k * k);
      sum += term;
      if (term < 1e-15) break;
    }
    return sum;
  };
  const beta0 = besselI0(beta);
  for (let n = 0; n < size; n++) {
    const r = (2 * n) / (size - 1) - 1; // -1 .. 1
    window[n] = besselI0(beta * Math.sqrt(Math.max(0, 1 - r * r))) / beta0;
  }
  return window;
}

export function sinc(x) {
  if (Math.abs(x) < 1e-15) return 1;
  return Math.sin(Math.PI * x) / (Math.PI * x);
}

// 把单声道从 fromRate 重采样到 toRate。返回新数组，绝不原地修改原素材。
export function resampleChannel(input, fromRate, toRate, options = {}) {
  if (!(fromRate > 0) || !(toRate > 0)) throw Error('重采样采样率必须为正数');
  if (input.length === 0) return new Float32Array(0);
  // 同率（包括设备切回原采样率）直接从本轮原制备素材复制重建。
  if (fromRate === toRate) return Float32Array.from(input);

  const half = options.halfTaps ?? DEFAULT_HALF_TAPS;
  const beta = options.beta ?? DEFAULT_KAISER_BETA;
  const window = kaiserWindow(2 * half + 1, beta);
  const ratio = toRate / fromRate;
  // 以输入样点为单位的截止频率（周期/样点）：取两侧奈奎斯特的较小者。
  const cutoff = Math.min(1, ratio) / 2;
  const outputLength = Math.max(1, Math.round(input.length * toRate / fromRate));
  const output = new Float32Array(outputLength);

  for (let m = 0; m < outputLength; m++) {
    const coordinate = m / ratio; // 该输出样点对应的输入坐标
    const base = Math.floor(coordinate);
    const fraction = coordinate - base;
    let weighted = 0;
    let coefficientSum = 0;
    for (let j = -half; j <= half; j++) {
      const sourceIndex = base + j;
      if (sourceIndex < 0 || sourceIndex >= input.length) continue;
      const t = fraction - j; // coordinate - sourceIndex
      const kernel = 2 * cutoff * sinc(2 * cutoff * t) * window[j + half];
      weighted += kernel * input[sourceIndex];
      coefficientSum += kernel;
    }
    // 直流归一：恒定信号与通带内电平不受滤波器增益影响。
    output[m] = coefficientSum === 0 ? 0 : weighted / coefficientSum;
  }
  return output;
}

// 多声道共用同一个带宽、窗长与时间基；声道顺序保持不变。
export function resampleTracks(tracks, fromRate, toRate, options = {}) {
  if (!Array.isArray(tracks) || tracks.length === 0) throw Error('没有可重采样的声道');
  return tracks.map(track => resampleChannel(track, fromRate, toRate, options));
}
