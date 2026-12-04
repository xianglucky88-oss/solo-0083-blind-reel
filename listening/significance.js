// 各频带独立等概率抽取平衡序列（每轮 4A/4B），按每带实际答案计算
// 在所有平衡分配中达到该命中数或更高的精确随机概率（超几何尾），
// 再用预先设定的总体显著水平 alpha 与共同临界值判定通过与否。
//
// 复算规则（Bonferroni）：
//   每带临界值 alphaBand = alpha / 带数；
//   带 i 通过 <=> 该带尾概率 p_i <= alphaBand。
// 若所有带都不能辨别，任一带误报的机会（族系误差率）上界为
//   P(任一 p_i <= alphaBand) <= sum_i alphaBand = alpha。
import { tail } from './chance.js';

export const ROUNDS_PER_BAND = 8;
export const POSITIVE_PER_BAND = ROUNDS_PER_BAND / 2;

export function bandProbability(correct, rounds = ROUNDS_PER_BAND) {
  if (!Number.isInteger(correct) || correct < 0 || correct > rounds) throw Error('命中数超出轮数范围');
  return tail(rounds, POSITIVE_PER_BAND, POSITIVE_PER_BAND, correct);
}

export function criticalLevel(alpha, bandCount) {
  if (!(alpha > 0 && alpha < 1)) throw Error('总体显著水平须位于 0 与 1 之间');
  if (!Number.isInteger(bandCount) || bandCount < 2 || bandCount > 4) throw Error('带数须为 2 到 4');
  return alpha / bandCount;
}

export function judgeBands(perBandCorrect, alpha) {
  const bandCount = perBandCorrect.length;
  const alphaBand = criticalLevel(alpha, bandCount);
  const rows = perBandCorrect.map((correct, band) => {
    const probability = bandProbability(correct);
    return {
      band,
      correct,
      rounds: ROUNDS_PER_BAND,
      probability,
      critical: alphaBand,
      passed: probability <= alphaBand
    };
  });
  return {
    alpha,
    bandCount,
    critical: alphaBand,
    rule: '每带尾概率 p <= alpha / 带数（Bonferroni 共同临界值）',
    familyWiseBound: alpha,
    rows
  };
}
