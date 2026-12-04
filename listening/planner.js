import { cyclicAnswers, normalizePattern } from './answers.js';
import { hitDistribution, tailCounts, ratioOf, normalizeRule } from './run-rules.js';

/**
 * 开场前的“串猜场次规划”。
 *
 * 组织者给出：
 *  - pattern：一小串会循环使用的假想答案（仅 A/B）；
 *  - candidates 或 counts × maxRuns：若干候选 (轮数 n, 连号上限 L) 档位；
 *  - target：目标随机匹配概率 q（0 ≤ q ≤ 1）。
 *
 * 对每个合法档位，把循环串展开成长度 n 的答案向量，在 U(n,L) 上
 * 精确计算命中数分布。对每个“该答法确实能取得”的成绩 k，
 * 尾概率 T(k)=P(H≥k)。档位达标当且仅当存在合法轮序使其成绩 k
 * 满足 T(k) ≤ q（等价于该答法的最高可能命中所对应的尾概率 ≤ q）。
 *
 * 选择规则：达标档位中取轮数最短者；同轮数取上限最宽松（L 最大）者。
 * “至少要答对几轮” = 该档位上满足 T(k) ≤ q 的最低可取得成绩。
 * 全程只有组合计数，不调用随机数、不创建会话、不输出任何具体正式轮序。
 */

export function parseNumberList(text) {
  if (Array.isArray(text)) return text.map(Number);
  if (typeof text !== 'string') throw Error('候选轮数/上限须为逗号分隔的数字列表');
  const parts = text.split(/[,，、\s;；]+/).filter(Boolean);
  if (!parts.length) throw Error('请至少填写一个候选数字');
  return parts.map((part, index) => {
    const value = Number(part);
    if (!Number.isFinite(value)) throw Error(`候选数字“${part}”无法识别`);
    return value;
  });
}

function toPairs(input) {
  if (Array.isArray(input.candidates) && input.candidates.length) {
    return input.candidates.map((c, index) => {
      if (Array.isArray(c)) return { count: c[0], maxRun: c[1] };
      return { count: c.count ?? c.rounds ?? c.n, maxRun: c.maxRun ?? c.cap ?? c.limit ?? c.max };
    });
  }
  const counts = Array.isArray(input.counts) ? input.counts : parseNumberList(input.counts ?? '');
  const maxRuns = Array.isArray(input.maxRuns) ? input.maxRuns : parseNumberList(input.maxRuns ?? '');
  if (!counts.length || !maxRuns.length) throw Error('请至少给出一个候选轮数和一个候选上限');
  const pairs = [];
  for (const count of counts) for (const maxRun of maxRuns) pairs.push({ count, maxRun });
  return pairs;
}

function evaluateTier(pair, pattern, target) {
  const requested = { count: Number(pair.count), maxRun: Number(pair.maxRun) };
  const invalid = (error) => ({ ...requested, legal: false, error, meets: false, levels: [] });
  let rule;
  try {
    rule = normalizeRule(requested.count, requested.maxRun);
  } catch (error) {
    return invalid(error.message);
  }
  let answers;
  try {
    answers = cyclicAnswers(pattern, rule.count);
  } catch (error) {
    return invalid(error.message);
  }
  const { distribution, total } = hitDistribution(rule.count, rule.maxRun, answers);
  const levels = [];
  let maxHits = null;
  for (let hits = 0; hits <= rule.count; hits++) {
    if (distribution[hits] === 0n) continue;
    maxHits = hits;
    const { favorable } = tailCounts(distribution, hits);
    const probability = ratioOf(favorable, total);
    levels.push({
      hits,
      exactWays: distribution[hits].toString(),
      tailFavorable: favorable.toString(),
      total: total.toString(),
      probability,
      meetsTarget: probability <= target
    });
  }
  const qualifying = levels.filter(level => level.meetsTarget);
  const requiredCorrect = qualifying.length ? Math.min(...qualifying.map(level => level.hits)) : null;
  const requiredLevel = requiredCorrect === null ? null : levels.find(level => level.hits === requiredCorrect);
  const bestLevel = levels[levels.length - 1] ?? null;
  return {
    count: rule.count,
    maxRun: rule.maxRun,
    legal: true,
    universe: total.toString(),
    maxHits,
    requiredCorrect,
    requiredProbability: requiredLevel?.probability ?? null,
    requiredTail: requiredLevel ? { favorable: requiredLevel.tailFavorable, total: requiredLevel.total } : null,
    bestProbability: bestLevel?.probability ?? null,
    bestTail: bestLevel ? { favorable: bestLevel.tailFavorable, total: bestLevel.total } : null,
    levels,
    meets: requiredCorrect !== null
  };
}

function percentText(p) {
  if (p === 0) return '0%';
  const scaled = p * 100;
  return scaled >= 0.01 ? `${scaled.toFixed(2)}%` : `${scaled.toExponential(2)}%`;
}

function buildMessage(pattern, target, rows, recommendation) {
  const targetText = percentText(target);
  if (recommendation) {
    const r = recommendation;
    return `推荐最短合法场次：${r.count} 轮、最大连号 ${r.maxRun}（同轮数已取最宽松上限）。循环串“${pattern}”至少要答对 ${r.requiredCorrect} 轮：该成绩在全部 ${r.universe} 条合法轮序中的随机尾概率为 ${percentText(r.requiredProbability)}（${r.requiredTail.favorable}/${r.requiredTail.total}），不超过目标 ${targetText}。该答法在本规则下最高可命中 ${r.maxHits} 轮。`;
  }
  const legalRows = rows.filter(row => row.legal);
  if (!legalRows.length) {
    const details = rows.map(row => `${row.count} 轮/上限 ${row.maxRun}：${row.error}`).join('；');
    return `没有可行档：所有候选设置都不是合法场次（${details}）。请使用偶数轮数和不小于 1 的整数上限后重试。`;
  }
  const short = [...legalRows].sort((a, b) => a.count - b.count || b.maxRun - a.maxRun)[0];
  const failed = legalRows.map(row => {
    const best = row.bestTail ? `最高命中 ${row.maxHits}/${row.count} 的尾概率 ${percentText(row.bestProbability)}（${row.bestTail.favorable}/${row.bestTail.total}）` : '无可用成绩';
    return `${row.count} 轮/上限 ${row.maxRun}：${best}`;
  });
  return `没有可行档：候选合法场次中，使用循环串“${pattern}”时没有任何一种可取得的成绩能把随机尾概率降到目标 ${targetText} 或更低。最短候选 ${short.count} 轮/上限 ${short.maxRun} 的情况为${failed[0].replace(/^[^：]+：/, '')}。可增加候选轮数、放宽目标概率或更换假想答案串；各档明细见下表。`;
}

export function planSession(input = {}) {
  const pattern = normalizePattern(input.pattern ?? '');
  const target = Number(input.target);
  if (!Number.isFinite(target) || target < 0 || target > 1) {
    throw Error('目标随机匹配概率须为 0 到 1 之间的数（如 0.05 表示 5%）');
  }
  const pairs = toPairs(input);
  const rows = pairs.map(pair => evaluateTier(pair, pattern, target));
  const feasible = rows
    .filter(row => row.meets)
    .sort((a, b) => (a.count - b.count) || (b.maxRun - a.maxRun));
  const recommendation = feasible[0] ?? null;
  return {
    pattern,
    patternLength: pattern.length,
    target,
    targetText: percentText(target),
    rows,
    recommendation,
    message: buildMessage(pattern, target, rows, recommendation)
  };
}

export { percentText };
