import { SILENCE_RMS, MIN_CALIBRATION_DURATION, PEAK_LIMIT } from './policy.js';
import { measure } from './measure.js';

export class CalibrationError extends Error {
  constructor(code, message, conflicts = []) {
    super(message);
    this.name = 'CalibrationError';
    this.code = code;
    this.conflicts = conflicts;
  }
}

const dBToGain = dB => 10 ** (dB / 20);
const gainToDB = gain => 20 * Math.log10(gain);
const EPS = 1e-12;

// 段输入（秒，相对试听选区起点）转为样点区间
function resolveSpans(segments, length, rate) {
  if (!Array.isArray(segments) || segments.length === 0) throw Error('至少选择一个校准小段');
  const minSamples = Math.max(1, Math.ceil(MIN_CALIBRATION_DURATION * rate));
  const spans = segments.map((seg, index) => {
    if (!seg || ![seg.start, seg.end].every(Number.isFinite)) {
      throw new CalibrationError('invalid-segment', `第 ${index + 1} 个校准小段缺少有效的起止秒数`);
    }
    const start = Math.round(seg.start * rate);
    const end = Math.round(seg.end * rate);
    if (start < 0 || end > length || end - start < minSamples) {
      throw new CalibrationError('invalid-segment',
        `第 ${index + 1} 个校准小段越界或短于 ${MIN_CALIBRATION_DURATION} 秒，需重选`);
    }
    return { index, start, end, label: seg.label ?? `第 ${index + 1} 段` };
  }).sort((x, y) => x.start - y.start);
  for (let i = 1; i < spans.length; i++) {
    if (spans[i].start < spans[i - 1].end) {
      throw new CalibrationError('overlap', `校准小段不得重叠：${spans[i - 1].label} 与 ${spans[i].label} 重叠，需重选`);
    }
  }
  return spans;
}

function validateOptions(options, rate) {
  const numbers = {
    toleranceDb: options?.toleranceDb,
    maxExtraDb: options?.maxExtraDb,
    slewDbPerSecond: options?.slewDbPerSecond
  };
  for (const [name, value] of Object.entries(numbers)) {
    if (!Number.isFinite(value) || value < 0) throw Error(`${name} 须为非负有限数值`);
  }
  if (numbers.slewDbPerSecond <= 0) throw Error('每秒分贝限速须为正数');
  return {
    toleranceGain: dBToGain(numbers.toleranceDb),
    minExtra: dBToGain(-numbers.maxExtraDb),
    maxExtra: dBToGain(numbers.maxExtraDb),
    maxStepDb: numbers.slewDbPerSecond / rate,
    maxStepGain: dBToGain(numbers.slewDbPerSecond / rate)
  };
}

// 计算各校准台的目标增益与可行增益盒
function buildPlateaus(spans, aTracks, bTracks, limits) {
  const plateaus = [];
  const conflicts = [];
  for (const span of spans) {
    const aPart = aTracks.map(track => track.subarray(span.start, span.end));
    const bPart = bTracks.map(track => track.subarray(span.start, span.end));
    const aStat = measure(aPart);
    const bStat = measure(bPart);
    if (Math.min(aStat.rms, bStat.rms) < SILENCE_RMS) {
      conflicts.push({
        type: 'silence', segment: span.label, start: span.start, end: span.end,
        message: `${span.label} 有一侧低于原静音门槛（RMS < ${SILENCE_RMS}），该段需重选`
      });
      continue;
    }
    const target = aStat.rms / bStat.rms;
    const localPeak = bStat.peak;
    // 峰值约束：该段样点 |x|*g <= 0.96；用段内实际峰值给出本段硬上限
    const peakCap = localPeak > EPS ? PEAK_LIMIT / localPeak : Infinity;
    const lo = Math.max(limits.minExtra, target / limits.toleranceGain);
    const hi = Math.min(limits.maxExtra, target * limits.toleranceGain, peakCap);
    plateaus.push({
      ...span, target, targetDb: gainToDB(target),
      rmsA: aStat.rms, rmsB: bStat.rms, peak: localPeak,
      peakCap, lo, hi, value: null
    });
    if (lo > hi + EPS) {
      const reasons = [];
      if (target / limits.toleranceGain > limits.maxExtra || target * limits.toleranceGain < limits.minExtra) {
        reasons.push(`额外增益目标 ${gainToDB(target).toFixed(2)} dB 超出 ± 上限（区间 ${gainToDB(lo).toFixed(2)} ~ ${gainToDB(Math.min(limits.maxExtra, target * limits.toleranceGain)).toFixed(2)} dB 为空）`);
      }
      if (peakCap < lo) {
        reasons.push(`96% 峰值余量只允许额外增益 ≤ ${gainToDB(peakCap).toFixed(2)} dB，而容差要求 ≥ ${gainToDB(lo).toFixed(2)} dB`);
      }
      conflicts.push({
        type: 'plateau-infeasible', segment: span.label, start: span.start, end: span.end,
        targetDb: gainToDB(target), peakCapDb: Number.isFinite(peakCap) ? gainToDB(peakCap) : null,
        message: `${span.label} 校准条件相冲：${reasons.join('；') || '容差区间为空'}，需重选或放宽容差/增益上限`
      });
    }
  }
  if (conflicts.length) {
    throw new CalibrationError('segment-conflict',
      '校准小段存在不可满足的条件，未对 B 施加任何时变增益', conflicts);
  }
  return plateaus;
}

// 按每秒分贝限速做双向区间传播，返回各台可行增益，冲突时给出定位
function solvePlateaus(plateaus, limits, slewDbPerSecond) {
  const conflicts = [];
  // 前向传播：box[i].hi <= box[i-1].hi * k^distance
  for (let i = 1; i < plateaus.length; i++) {
    const distance = plateaus[i].start - plateaus[i - 1].end;
    const stepUp = limits.maxStepGain ** distance;
    plateaus[i].hi = Math.min(plateaus[i].hi, plateaus[i - 1].hi * stepUp);
  }
  // 反向传播：box[i].lo >= box[i+1].lo / k^distance
  for (let i = plateaus.length - 2; i >= 0; i--) {
    const distance = plateaus[i + 1].start - plateaus[i].end;
    const stepUp = limits.maxStepGain ** distance;
    plateaus[i].lo = Math.max(plateaus[i].lo, plateaus[i + 1].lo / stepUp);
  }
  for (const p of plateaus) {
    if (p.lo > p.hi + EPS) {
      conflicts.push({
        type: 'slew', segment: p.label, start: p.start, end: p.end,
        targetDb: p.targetDb,
        message: `${p.label} 的容差增益区间在每秒 ${slewDbPerSecond} dB 限速下与相邻小段无法同时满足，需放宽限速或重选小段`
      });
    }
  }
  if (conflicts.length) {
    throw new CalibrationError('slew-conflict', '过渡限速与校准容差相冲，未对 B 施加任何时变增益', conflicts);
  }
  // 取可行区间内尽量靠近目标且偏保守（较小增益，利于峰值安全）的解
  return plateaus.map(p => {
    p.value = Math.min(Math.max(p.target, p.lo), p.hi);
    return p.value;
  });
}

// 生成逐样点增益曲线（dB 域限速线性过渡），并做逐样点峰值校验
function buildCurve(plateaus, length, bTracks, limits) {
  const curve = new Float64Array(length);
  const stepDb = limits.maxStepDb;
  let cursor = 0;
  for (let i = 0; i < plateaus.length; i++) {
    const p = plateaus[i];
    // 台面前区域：保持上一个台面值（首台前保持首个台面值）
    const beforeValue = i === 0 ? plateaus[0].value : plateaus[i - 1].value;
    while (cursor < p.start) { curve[cursor++] = beforeValue; }
    // 台面内部：恒定增益
    for (let n = p.start; n < p.end; n++) curve[n] = p.value;
    cursor = p.end;
    if (i + 1 < plateaus.length) {
      const next = plateaus[i + 1];
      const gap = next.start - p.end;
      const spanDb = gainToDB(next.value) - gainToDB(p.value);
      const stepsNeeded = Math.ceil(Math.abs(spanDb) / stepDb - EPS);
      if (stepsNeeded > gap) {
        throw new CalibrationError('slew-conflict', '过渡限速与校准容差相冲，未对 B 施加任何时变增益', [{
          type: 'slew', segment: `${p.label} -> ${next.label}`, start: p.end, end: next.start,
          message: `${p.label} 到 ${next.label} 间距 ${gap} 样点不足以按限速完成 ${spanDb.toFixed(2)} dB 过渡，需放宽限速或重选小段`
        }]);
      }
      for (let n = 0; n < gap; n++) {
        const t = stepsNeeded === 0 ? 1 : Math.min(1, (n + 1) / stepsNeeded);
        curve[p.end + n] = dBToGain(gainToDB(p.value) + spanDb * t);
      }
      cursor = next.start;
    }
  }
  // 最后台面之后：保持末台面值
  const lastValue = plateaus[plateaus.length - 1].value;
  while (cursor < length) curve[cursor++] = lastValue;

  // 逐样点校验：相邻样点限速、正负增益上限、96% 峰值
  const conflicts = [];
  let prevDb = gainToDB(curve[0]);
  for (let n = 0; n < length; n++) {
    const db = gainToDB(curve[n]);
    if (curve[n] < limits.minExtra - EPS || curve[n] > limits.maxExtra + EPS) {
      conflicts.push({ type: 'gain-limit', sample: n, message: `样点 ${n} 的额外增益 ${db.toFixed(2)} dB 超出 ± 上限` });
      break;
    }
    if (n > 0 && Math.abs(db - prevDb) > stepDb + 1e-9) {
      conflicts.push({ type: 'slew', sample: n, message: `样点 ${n} 相邻增益变化 ${Math.abs(db - prevDb).toFixed(4)} dB 超过限速 ${stepDb.toFixed(4)} dB/样点` });
      break;
    }
    for (const track of bTracks) {
      if (Math.abs(track[n]) * curve[n] > PEAK_LIMIT + 1e-9) {
        conflicts.push({ type: 'peak', sample: n, message: `样点 ${n} 施加增益后峰值超过满幅的 96%，需重选或放宽条件；禁止削峰` });
        break;
      }
    }
    if (conflicts.length) break;
    prevDb = db;
  }
  if (conflicts.length) {
    throw new CalibrationError('curve-conflict', '增益曲线不满足限速或峰值条件，未对 B 施加任何时变增益', conflicts);
  }
  return curve;
}

function applyCurve(tracks, curve) {
  return tracks.map(track => {
    const out = new Float32Array(track.length);
    for (let n = 0; n < track.length; n++) out[n] = track[n] * curve[n];
    return out;
  });
}

/**
 * 在整体电平匹配结果之上，仅对 B 施加逐样点额外增益。
 * @param {{A: Float32Array[], B: Float32Array[]}} tracks 整体匹配后的两条轨（多声道）
 * @param {Array<{start:number,end:number,label?:string}>} segments 校准小段（秒，相对选区起点）
 * @param {{toleranceDb:number,maxExtraDb:number,slewDbPerSecond:number}} options
 * @param {number} rate 采样率
 */
export function calibrateB(tracks, segments, options, rate) {
  const limits = validateOptions(options, rate);
  const length = tracks.A[0].length;
  const spans = resolveSpans(segments, length, rate);
  const plateaus = buildPlateaus(spans, tracks.A, tracks.B, limits);
  solvePlateaus(plateaus, limits, options.slewDbPerSecond);
  const curve = buildCurve(plateaus, length, tracks.B, limits);
  const calibratedB = applyCurve(tracks.B, curve);

  // 处理后复核：每个校准段合并声道 RMS 差须在容差内，且全轨峰值 <= 96%
  const checks = plateaus.map(p => {
    const aStat = measure(tracks.A.map(t => t.subarray(p.start, p.end)));
    const bStat = measure(calibratedB.map(t => t.subarray(p.start, p.end)));
    const diffDb = gainToDB(aStat.rms / bStat.rms);
    return {
      segment: p.label, start: p.start, end: p.end,
      rmsA: aStat.rms, rmsB: bStat.rms, diffDb,
      extraDb: gainToDB(p.value), targetDb: p.targetDb,
      withinTolerance: Math.abs(diffDb) <= options.toleranceDb + 1e-6
    };
  });
  if (checks.some(c => !c.withinTolerance)) {
    throw new CalibrationError('tolerance-check', '校准后 RMS 复核超出容差，未通过的小段需重选',
      checks.filter(c => !c.withinTolerance).map(c => ({ type: 'tolerance', ...c })));
  }
  const peakB = measure(calibratedB).peak;
  if (peakB > PEAK_LIMIT + 1e-9) {
    throw new CalibrationError('peak-check', '校准后 B 峰值超过满幅的 96%，禁止削峰，需重选或放宽条件');
  }
  const extra = Array.from(curve.map(gainToDB));
  const minExtraDb = Math.min(...extra);
  const maxExtraDbObserved = Math.max(...extra);
  return {
    tracks: { A: tracks.A, B: calibratedB },
    curve,
    plateaus: checks,
    summary: {
      segments: checks.length,
      minExtraDb, maxExtraDb: maxExtraDbObserved,
      slewDbPerSecond: options.slewDbPerSecond,
      toleranceDb: options.toleranceDb,
      peak: peakB
    }
  };
}
