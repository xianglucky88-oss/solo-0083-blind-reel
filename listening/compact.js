// 共同静音紧缩（可选模式）。
//
// 时间坐标约定：
// - 素材原始时间以 WAV 起点为 0；试听选区 segment = { start, end } 是素材内的样点下标。
// - 检测与删样都在“裁出的选区”局部坐标 [0, N) 上进行，N = segment.end - segment.start。
// - 紧缩后播放坐标为紧缩样点坐标 [0, M)，M = N - 删掉的样点总数。
// - A、B 两份素材使用同一份 cut/piece 计划，因此每处删去的样点区间在两份素材上完全相同。

function atLeastSamples(seconds, rate) {
  return Math.max(0, Math.ceil(Number(seconds) * rate - 1e-6));
}

export function compactSettings(input = {}) {
  const threshold = Number(input.threshold);
  const minSilence = Number(input.minSilence);
  const guard = Number(input.guard);
  const minReduction = Number(input.minReduction);
  if (![threshold, minSilence, guard, minReduction].every(Number.isFinite)) {
    throw Error('紧缩参数需要全部填写有效数值');
  }
  if (!(threshold >= 0 && threshold < 1)) {
    throw Error('共同静音幅值阈值须为 0（含）到 1（不含）之间的线性幅值');
  }
  if (minSilence < 0) throw Error('最短静音持续时间不能为负');
  if (guard < 0) throw Error('每处两端必须留下的最短时间不能为负');
  if (minReduction < 0) throw Error('整段至少缩短时长不能为负');
  return { threshold, minSilence, guard, minReduction };
}

// 逐样点取两份素材“全部声道”的最大绝对幅值；只有所有声道都严格低于阈值才算共同静音。
function commonQuietMask(tracksA, tracksB, threshold) {
  const n = tracksA[0].length;
  const quiet = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let maximum = 0;
    for (const track of tracksA) {
      const value = Math.abs(track[i]);
      if (value > maximum) maximum = value;
    }
    for (const track of tracksB) {
      const value = Math.abs(track[i]);
      if (value > maximum) maximum = value;
    }
    quiet[i] = maximum < threshold ? 1 : 0;
  }
  return quiet;
}

function findRuns(mask) {
  const runs = [];
  let i = 0;
  while (i < mask.length) {
    if (mask[i] === 0) { i++; continue; }
    const start = i;
    while (i < mask.length && mask[i] === 1) i++;
    runs.push({ start, end: i });
  }
  return runs;
}

// 保留段（未删样点）在原始局部坐标与紧缩坐标之间的对应表。
function buildPieces(cuts, n) {
  const pieces = [];
  let original = 0;
  let compact = 0;
  for (const cut of cuts) {
    if (cut.start > original) {
      const length = cut.start - original;
      pieces.push({ origStart: original, origEnd: cut.start, compStart: compact, compEnd: compact + length });
      compact += length;
    }
    original = cut.end;
  }
  if (original < n) {
    const length = n - original;
    pieces.push({ origStart: original, origEnd: n, compStart: compact, compEnd: compact + length });
  }
  return pieces;
}

// 生成紧缩计划。任一硬性条件不满足都抛出带原因的错误，调用方据此阻止开场。
export function planCompact(tracksA, tracksB, input, rate, segment) {
  const options = compactSettings(input);
  if (tracksB.length !== tracksA.length) throw Error('紧缩要求 A/B 声道数一致');
  const n = tracksA[0]?.length ?? 0;
  if (!n || tracksB[0]?.length !== n) throw Error('紧缩要求 A/B 裁切长度一致且非空');

  const minRunSamples = atLeastSamples(options.minSilence, rate);
  const guardSamples = atLeastSamples(options.guard, rate);
  const minReductionSamples = atLeastSamples(options.minReduction, rate);

  const mask = commonQuietMask(tracksA, tracksB, options.threshold);
  const cuts = [];
  for (const run of findRuns(mask)) {
    const runLength = run.end - run.start;
    if (runLength < minRunSamples) continue; // 短于“最短持续时间”的等待不动
    // 工作台的剪接决定：在每处静音等待两端各留下至少 guard 秒，
    // 中间其余共同静音样点整段删去。贴选区起点/末尾的等待同此约束。
    const start = run.start + guardSamples;
    const end = run.end - guardSamples;
    if (end <= start) continue; // 两端保留量已占满，没有可删样点
    cuts.push({ start, end, runStart: run.start, runEnd: run.end });
  }
  cuts.sort((left, right) => left.start - right.start);
  for (let i = 1; i < cuts.length; i++) {
    if (cuts[i].start < cuts[i - 1].end) throw Error('紧缩剪接区间发生重叠');
  }

  const pieces = buildPieces(cuts, n);
  const deleted = cuts.reduce((sum, cut) => sum + cut.end - cut.start, 0);
  const m = n - deleted;

  // 现有最短试听时长同样约束处理后的长度（与 range() 的判定一致）。
  if (m < rate / 10) {
    throw Error(`紧缩后长度 ${(m / rate).toFixed(3)} 秒，短于现有最短试听 0.1 秒，不能开场`);
  }
  // 整段最低压减量做不到时，说明实际能压多少并阻止开场。
  if (deleted < minReductionSamples) {
    const achievable = cuts.length
      ? `共有 ${cuts.length} 处合格共同等待，在阈值、最短持续与两端保留约束下最多压减 ${(deleted / rate).toFixed(3)} 秒`
      : '在当前幅值阈值与最短持续时间下没有可删的共同静音等待（压减 0.000 秒）';
    throw Error(`${achievable}；设定要求整段至少缩短 ${options.minReduction.toFixed(3)} 秒，未达到最低压减量，已阻止开场`);
  }

  const absolute = sample => (segment.start + sample) / rate;
  return Object.freeze({
    enabled: true,
    rate,
    segment: Object.freeze({ start: segment.start, end: segment.end }),
    options: Object.freeze(options),
    n,
    m,
    deleted,
    originalSeconds: n / rate,
    processedSeconds: m / rate,
    reductionSeconds: deleted / rate,
    cuts: Object.freeze(cuts.map((cut, index) => Object.freeze({
      id: index + 1,
      start: cut.start,
      end: cut.end,
      runStart: cut.runStart,
      runEnd: cut.runEnd,
      length: cut.end - cut.start,
      keepHead: cut.start - cut.runStart,
      keepTail: cut.runEnd - cut.end,
      runFrom: absolute(cut.runStart),
      runTo: absolute(cut.runEnd),
      from: absolute(cut.start),
      to: absolute(cut.end),
      deletedSeconds: (cut.end - cut.start) / rate,
      keepHeadSeconds: (cut.start - cut.runStart) / rate,
      keepTailSeconds: (cut.runEnd - cut.end) / rate
    }))),
    pieces: Object.freeze(pieces.map(piece => Object.freeze({ ...piece })))
  });
}

// 用同一份计划把任意一份素材的各声道拼成紧缩试听轨；A/B 调用同一 plan。
export function compactTracks(tracks, plan) {
  return tracks.map(track => {
    const output = new Float32Array(plan.m);
    let write = 0;
    for (const piece of plan.pieces) {
      const length = piece.origEnd - piece.origStart;
      output.set(track.subarray(piece.origStart, piece.origEnd), write);
      write += length;
    }
    return output;
  });
}

// 实际播放位置（紧缩样点坐标，可为小数）→ 对应的原素材局部样点坐标。
// 播放跨过删段时，映射会从删段前的保留点直接跳到删段后的第一个保留点。
export function originalAtCompact(plan, compactSample) {
  const p = Number.isFinite(compactSample) ? compactSample : 0;
  if (p <= 0) return plan.pieces[0]?.origStart ?? 0;
  if (p >= plan.m) return plan.n;
  for (const piece of plan.pieces) {
    if (p < piece.compEnd) return piece.origStart + (p - piece.compStart);
  }
  return plan.n;
}

// 原素材局部样点坐标 → 紧缩坐标（要求 x 落在保留样点或边界上）。
export function compactAtOriginal(plan, originalSample) {
  const x = Math.max(0, Math.min(plan.n, originalSample));
  for (const piece of plan.pieces) {
    if (x >= piece.origStart && x < piece.origEnd) {
      return piece.compStart + (x - piece.origStart);
    }
    if (x === piece.origEnd) return piece.compEnd;
  }
  return plan.m;
}

// 场中按原素材时间跳转：目标若落在删段内，改去该删段之后的第一个保留样点；
// 后面已无保留样点（删段贴着选区末尾）则到达末尾。
export function seekOriginal(plan, originalSample) {
  const requested = Math.max(0, Math.min(plan.n, Math.round(originalSample)));
  for (const cut of plan.cuts) {
    if (requested >= cut.start && requested < cut.end) {
      const compact = compactAtOriginal(plan, cut.end);
      return { requested, original: cut.end, compact, skipped: true, ended: compact >= plan.m, cutId: cut.id };
    }
  }
  const compact = compactAtOriginal(plan, requested);
  return { requested, original: requested, compact, skipped: false, ended: compact >= plan.m };
}

// 秒 → mm:ss.mmm，用于界面按实际播放位置显示原时间。
export function formatClock(seconds) {
  const ms = Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) * 1000));
  const minutes = Math.floor(ms / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  const millis = ms % 1000;
  return `${minutes}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}
