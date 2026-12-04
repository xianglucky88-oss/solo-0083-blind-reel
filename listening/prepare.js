import { common } from './compatibility.js';
import { range, matchingRange } from './range.js';
import { clip } from './clip.js';
import { removeOffset } from './baseline.js';
import { measure } from './measure.js';
import { gains, fixedGains } from './gains.js';
import { scale } from './scale.js';

function cutPair(pair, segment) {
  const [a, b] = pair;
  const left = removeOffset(clip(a, segment));
  const right = removeOffset(clip(b, segment));
  return { tracks: { A: left, B: right }, measured: { A: measure(left), B: measure(right) } };
}

function levelPair(cut, gainA, gainB) {
  return {
    tracks: { A: scale(cut.tracks.A, gainA), B: scale(cut.tracks.B, gainB) },
    measured: cut.measured,
    applied: { A: gainA, B: gainB }
  };
}

export function prepare(a, b, settings) {
  const config = common(a, b);
  const segment = range(settings, config.length, config.rate);
  const cut = cutPair([a, b], segment);
  const applied = gains(cut.measured.A, cut.measured.B);
  return { rate: config.rate, segment, tracks: levelPair(cut, applied.A, applied.B).tracks, measured: cut.measured, applied };
}

// 校验模式：正式 A/B 与另选的校验对照 A/B 共四条选段。
// 四条选段采样率、声道数与实际样点数一致；两对各自选择起点。
// 沿用去直流与静音门槛，四条共用一个尽可能高的合并声道 RMS 目标
// （原目标上限与 96% 峰值限制），每条只施加一个固定增益。
export function prepareExam(input) {
  const formalPair = input.formal.pair;
  const validationPair = input.validation.pair;
  const formalConfig = common(...formalPair);
  const validationConfig = common(...validationPair);
  if (validationConfig.rate !== formalConfig.rate || validationConfig.channels !== formalConfig.channels) {
    throw Error('校验对照片段必须与正式 A/B 使用相同的采样率和声道数');
  }
  const formalSegment = range(input.formal.settings, formalConfig.length, formalConfig.rate);
  const sampleCount = formalSegment.end - formalSegment.start;
  const validationSegment = matchingRange(input.validation.startSeconds, sampleCount, validationConfig.length, validationConfig.rate);

  const formalCut = cutPair(formalPair, formalSegment);
  const validationCut = cutPair(validationPair, validationSegment);
  const measuredAll = [
    formalCut.measured.A, formalCut.measured.B,
    validationCut.measured.A, validationCut.measured.B
  ];
  const { target, gains: allGains } = fixedGains(measuredAll);
  const [formalA, formalB, validationA, validationB] = allGains;

  return {
    rate: formalConfig.rate,
    channels: formalConfig.channels,
    target,
    formal: { segment: formalSegment, ...levelPair(formalCut, formalA, formalB) },
    validation: { segment: validationSegment, ...levelPair(validationCut, validationA, validationB) }
  };
}
