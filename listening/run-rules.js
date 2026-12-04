import { randomIndex } from './random.js';

/**
 * 连号上限模式（run-cap）的领域规则。
 *
 * 合法轮序 U(n, L)：长度 n 的 A/B 序列，A、B 各 n/2 轮，
 * 且任意连续同侧段（run）长度不超过 L。
 * 所有合法轮序等概率；所有计数均使用 BigInt 精确计算，不做抽样估计。
 */

export function normalizeRule(count, maxRun) {
  const n = Number(count);
  const limit = Number(maxRun);
  if (!Number.isInteger(n) || n < 2 || n % 2 !== 0) {
    throw Error('轮数须为不小于 2 的偶数，才能让 A、B 数量各半');
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw Error('最大连号上限须为不小于 1 的整数');
  }
  return { count: n, maxRun: limit };
}

const SYMBOL_CODE = { A: 1, B: 2 };

function encodeKey(hits, aUsed, run, lastCode, m, limit) {
  return (((hits * (m + 1) + aUsed) * (limit + 1) + run) * 3 + lastCode);
}

function decodeKey(key, m, limit) {
  const lastCode = key % 3;
  let rest = (key - lastCode) / 3;
  const run = rest % (limit + 1);
  rest = (rest - run) / (limit + 1);
  const aUsed = rest % (m + 1);
  const hits = (rest - aUsed) / (m + 1);
  return { hits, aUsed, run, lastCode };
}

/**
 * 按本场逐轮答案 answers（长度 n，元素为 'A'/'B'）计算命中数分布。
 * 返回 distribution[k] = 恰好命中 k 轮的合法轮序数（BigInt），total = 合法轮序总数。
 */
export function hitDistribution(count, maxRun, answers) {
  const { count: n, maxRun: limit } = normalizeRule(count, maxRun);
  if (!Array.isArray(answers) || answers.length !== n || answers.some(g => g !== 'A' && g !== 'B')) {
    throw Error('答案序列须与轮数等长且只含 A、B');
  }
  const m = n / 2;
  let dp = new Map([[encodeKey(0, 0, 0, 0, m, limit), 1n]]);
  for (let pos = 0; pos < n; pos++) {
    const next = new Map();
    const bUsedBefore = pos; // 已处理 pos 轮，B 用量 = pos - aUsed（在解码后计算）
    for (const [key, ways] of dp) {
      const state = decodeKey(key, m, limit);
      const bUsed = pos - state.aUsed;
      for (const symbol of ['A', 'B']) {
        const code = SYMBOL_CODE[symbol];
        const nextA = state.aUsed + (symbol === 'A' ? 1 : 0);
        const nextB = bUsed + (symbol === 'B' ? 1 : 0);
        if (nextA > m || nextB > m) continue;
        const nextRun = state.lastCode === 0 ? 1 : (state.lastCode === code ? state.run + 1 : 1);
        if (nextRun > limit) continue;
        const nextHits = state.hits + (answers[pos] === symbol ? 1 : 0);
        const nextKey = encodeKey(nextHits, nextA, nextRun, code, m, limit);
        next.set(nextKey, (next.get(nextKey) ?? 0n) + ways);
      }
    }
    dp = next;
  }
  const distribution = new Array(n + 1).fill(0n);
  let total = 0n;
  for (const [key, ways] of dp) {
    const { hits } = decodeKey(key, m, limit);
    distribution[hits] += ways;
    total += ways;
  }
  if (total === 0n) throw Error('该轮数与连号上限没有合法轮序');
  return { distribution, total };
}

/** 命中数 ≥ score 的合法轮序数与总数（精确尾计数）。 */
export function tailCounts(distribution, score) {
  let favorable = 0n;
  for (let hits = score; hits < distribution.length; hits++) favorable += distribution[hits];
  return { favorable, total: distribution.reduce((sum, ways) => sum + ways, 0n) };
}

/** BigInt 精确计数对应的双精度比例（展示与比较用；精确值请用 tailCounts）。 */
export function ratioOf(favorable, total) {
  return Number(favorable) / Number(total);
}

export function tailProbability(count, maxRun, answers, score) {
  const { distribution } = hitDistribution(count, maxRun, answers);
  const { favorable, total } = tailCounts(distribution, score);
  return ratioOf(favorable, total);
}

/** 合法轮序总数（BigInt）。 */
export function legalSequenceCount(count, maxRun) {
  const n = Number(count);
  return hitDistribution(n, maxRun, Array.from({ length: n }, () => 'A')).total;
}

/** 小规模穷举全部合法轮序，仅供校验/演示；正式概率一律走 hitDistribution。 */
export function enumerateLegal(count, maxRun) {
  const { count: n, maxRun: limit } = normalizeRule(count, maxRun);
  const m = n / 2;
  const out = [];
  const rec = (pos, aUsed, lastCode, run, seq) => {
    if (pos === n) {
      if (aUsed === m) out.push(seq);
      return;
    }
    const bUsed = pos - aUsed;
    for (const symbol of ['A', 'B']) {
      const code = SYMBOL_CODE[symbol];
      const nextA = aUsed + (symbol === 'A' ? 1 : 0);
      const nextB = bUsed + (symbol === 'B' ? 1 : 0);
      if (nextA > m || nextB > m) continue;
      const nextRun = lastCode === 0 ? 1 : (lastCode === code ? run + 1 : 1);
      if (nextRun > limit) continue;
      rec(pos + 1, nextA, code, nextRun, seq + symbol);
    }
  };
  rec(0, 0, 0, 0, '');
  return out;
}

/**
 * 从 U(n, L) 中均匀抽取一条完整轮序：
 * 每一步按“选定该符号后的合法补全数”为权重选择，
 * 因此每条完整合法轮序被抽中的概率都是 1/|U|。
 * random 遵循本项目约定 (bound:number) => [0,bound) 的整数。
 */
export function drawCappedSequence(count, maxRun, random = randomIndex) {
  const { count: n, maxRun: limit } = normalizeRule(count, maxRun);
  const m = n / 2;
  const memo = new Map();
  function completions(pos, aUsed, lastCode, run) {
    if (pos === n) return aUsed === m ? 1n : 0n;
    const key = `${pos}|${aUsed}|${lastCode}|${run}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    const bUsed = pos - aUsed;
    let total = 0n;
    for (const symbol of ['A', 'B']) {
      const code = SYMBOL_CODE[symbol];
      const nextA = aUsed + (symbol === 'A' ? 1 : 0);
      const nextB = bUsed + (symbol === 'B' ? 1 : 0);
      if (nextA > m || nextB > m) continue;
      const nextRun = lastCode === 0 ? 1 : (lastCode === code ? run + 1 : 1);
      if (nextRun > limit) continue;
      total += completions(pos + 1, nextA, code, nextRun);
    }
    memo.set(key, total);
    return total;
  }
  const sequence = [];
  let aUsed = 0;
  let lastCode = 0;
  let run = 0;
  for (let pos = 0; pos < n; pos++) {
    const bUsed = pos - aUsed;
    const options = [];
    let totalWeight = 0n;
    for (const symbol of ['A', 'B']) {
      const code = SYMBOL_CODE[symbol];
      const nextA = aUsed + (symbol === 'A' ? 1 : 0);
      const nextB = bUsed + (symbol === 'B' ? 1 : 0);
      if (nextA > m || nextB > m) continue;
      const nextRun = lastCode === 0 ? 1 : (lastCode === code ? run + 1 : 1);
      if (nextRun > limit) continue;
      const weight = completions(pos + 1, nextA, code, nextRun);
      if (weight > 0n) {
        options.push({ symbol, code, nextA, nextRun, weight });
        totalWeight += weight;
      }
    }
    if (totalWeight === 0n) throw Error('当前轮数与连号上限没有合法轮序，无法开场');
    const pick = BigInt(random(Number(totalWeight)));
    let cursor = pick;
    let chosen = options[options.length - 1];
    for (const option of options) {
      if (cursor < option.weight) { chosen = option; break; }
      cursor -= option.weight;
    }
    sequence.push(chosen.symbol);
    aUsed = chosen.nextA;
    lastCode = chosen.code;
    run = chosen.nextRun;
  }
  return sequence;
}
