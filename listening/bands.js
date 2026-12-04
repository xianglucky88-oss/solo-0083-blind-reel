// 离散频点上的相邻频带：完整覆盖直流（0）至奈奎斯特频点，2–4 个带。
// edges 为内部上边界（按 DFT 频点编号给出，不含 0 与奈奎斯特），
// 落在分界上的频点统一归入编号更大的上带。
export const BAND_LIMIT = 4;

export function defineBands(edges, frameLength) {
  if (!Number.isInteger(frameLength) || frameLength < 2) throw Error('帧长须至少为 2');
  if (!Array.isArray(edges) || edges.length < 1 || edges.length > BAND_LIMIT - 1) {
    throw Error(`频带数量须在 2 到 ${BAND_LIMIT} 个之间`);
  }
  const nyquistBin = frameLength >> 1;
  const boundaries = edges.map(value => {
    if (!Number.isInteger(value)) throw Error('分界频点须为整数编号');
    return value;
  });
  // 首带至少含直流外一个正频频点；分界严格递增且不越过奈奎斯特。
  boundaries.forEach((value, index) => {
    const minimum = index === 0 ? 2 : boundaries[index - 1] + 1;
    if (value < minimum || value >= nyquistBin) {
      throw Error('分界频点须严格递增，且每带至少含一个正频频点');
    }
  });
  const stops = [...boundaries.map(value => value - 1), nyquistBin];
  return stops.map((stop, band) => {
    const start = band === 0 ? 0 : boundaries[band - 1];
    return { band, start, stop };
  });
}

// 正频点（含直流与奈奎斯特）归属哪个带；边界点归编号更大的上带。
export function bandOfBin(bands, bin) {
  for (const { band, start, stop } of bands) {
    if (bin >= start && bin <= stop) return band;
  }
  return -1;
}

// 正频频点 bin 对应的负频点编号（共轭对称位置）。
export function negativeBin(bin, frameLength) {
  return (frameLength - bin) % frameLength;
}

// 把以 Hz 给出的分界换算到最近的 DFT 频点编号（频域决策仍以编号为准）。
export function edgesFromHz(frequencies, frameLength, rate) {
  return frequencies.map(hz => {
    if (!Number.isFinite(hz) || hz <= 0 || hz >= rate / 2) throw Error('分界频率须位于 0 与奈奎斯特频率之间');
    return Math.round(hz * frameLength / rate);
  });
}
