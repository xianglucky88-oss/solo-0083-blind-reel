import {
  CONDITION_IDS,
  ROUNDS_PER_CONDITION,
  IDENTITY_SEQUENCES,
  JOINT_DOMAIN_SIZE
} from './cross-design.js';

// 从逐轮记录中按“条件 + 格内轮位”还原每个条件的 4 个固定作答。
export function guessesByCellFromRounds(rounds) {
  const guessByCell = Object.fromEntries(
    CONDITION_IDS.map(id => [id, new Array(ROUNDS_PER_CONDITION).fill(null)])
  );
  for (const row of rounds) {
    if (!CONDITION_IDS.includes(row.conditionId)) throw Error(`未知交叉条件：${row.conditionId}`);
    if (!Number.isInteger(row.cellRound) || row.cellRound < 1 || row.cellRound > ROUNDS_PER_CONDITION) {
      throw Error('格内轮位记录无效');
    }
    if (!['A', 'B'].includes(row.guess)) throw Error('作答必须是 A 或 B');
    guessByCell[row.conditionId][row.cellRound - 1] = row.guess;
  }
  for (const conditionId of CONDITION_IDS) {
    if (guessByCell[conditionId].some(guess => guess === null)) throw Error(`条件 ${conditionId} 的四轮作答不完整`);
  }
  return guessByCell;
}

export function hitsFromRounds(rounds) {
  const hits = Object.fromEntries(CONDITION_IDS.map(id => [id, 0]));
  for (const row of rounds) {
    if (row.correct) hits[row.conditionId] += 1;
  }
  return hits;
}

// 三个命中率差：
// dOriginal   = 原左两条件 pooled 命中率 − 原右两条件 pooled 命中率
// dEar        = 输出左耳两条件 pooled 命中率 − 输出右耳两条件 pooled 命中率
// dInteraction= (原左→左耳 − 原左→右耳) − (原右→左耳 − 原右→右耳)
export function differencesFromHits(hits) {
  const rate = Object.fromEntries(CONDITION_IDS.map(id => [id, hits[id] / ROUNDS_PER_CONDITION]));
  const dOriginal = ((rate.OL_EL + rate.OL_ER) - (rate.OR_EL + rate.OR_ER)) / 2;
  const dEar = ((rate.OL_EL + rate.OR_EL) - (rate.OL_ER + rate.OR_ER)) / 2;
  const dInteraction = rate.OL_EL - rate.OL_ER - rate.OR_EL + rate.OR_ER;
  return { rate, dOriginal, dEar, dInteraction };
}

function tallyDistribution(map, value) {
  const key = String(value); // 所有差值都是 1/8 或 1/4 的整数倍，可精确表示
  map.set(key, (map.get(key) ?? 0) + 1);
}

function distributionToList(map) {
  return [...map.entries()]
    .map(([value, count]) => ({ value: Number(value), count }))
    .sort((x, y) => x.value - y.value);
}

// 固定实际作答（每个条件的 4 个猜法），在本场可抽到的全部 6^4 个联合身份序列上
// 精确枚举三个差值的随机分布与双侧尾概率。不做抽样、不做近似。
export function exactRandomTests(guessByCell, observed) {
  const sequences = IDENTITY_SEQUENCES;
  const sequenceCount = sequences.length; // 6
  const extreme = { dOriginal: 0, dEar: 0, dInteraction: 0 };
  const distributions = { dOriginal: new Map(), dEar: new Map(), dInteraction: new Map() };

  for (let i0 = 0; i0 < sequenceCount; i0++) {
    for (let i1 = 0; i1 < sequenceCount; i1++) {
      for (let i2 = 0; i2 < sequenceCount; i2++) {
        for (let i3 = 0; i3 < sequenceCount; i3++) {
          const indices = [i0, i1, i2, i3];
          const hits = {};
          CONDITION_IDS.forEach((conditionId, cellIndex) => {
            const candidate = sequences[indices[cellIndex]];
            const guesses = guessByCell[conditionId];
            let hit = 0;
            for (let position = 0; position < ROUNDS_PER_CONDITION; position++) {
              if (guesses[position] === candidate[position]) hit++;
            }
            hits[conditionId] = hit;
          });
          const diff = differencesFromHits(hits);
          tallyDistribution(distributions.dOriginal, diff.dOriginal);
          tallyDistribution(distributions.dEar, diff.dEar);
          tallyDistribution(distributions.dInteraction, diff.dInteraction);
          if (Math.abs(diff.dOriginal) >= Math.abs(observed.dOriginal) - 1e-12) extreme.dOriginal++;
          if (Math.abs(diff.dEar) >= Math.abs(observed.dEar) - 1e-12) extreme.dEar++;
          if (Math.abs(diff.dInteraction) >= Math.abs(observed.dInteraction) - 1e-12) extreme.dInteraction++;
        }
      }
    }
  }

  const makeTest = (name, statistic, extremeCount) => ({
    statistic,
    absStatistic: Math.abs(statistic),
    rule: `在 ${JOINT_DOMAIN_SIZE} 个等概率联合身份序列中，满足 |${name}| >= |实测| 的序列数 / ${JOINT_DOMAIN_SIZE}`,
    extreme: extremeCount,
    domainSize: JOINT_DOMAIN_SIZE,
    probability: extremeCount / JOINT_DOMAIN_SIZE
  });

  return {
    domain: {
      kind: 'four-cells-independent-balanced-sequences',
      cells: CONDITION_IDS,
      sequencesPerCell: sequenceCount,
      identitySequences: sequences.map(sequence => sequence.slice()),
      jointDomainSize: JOINT_DOMAIN_SIZE,
      jointProbability: 1 / JOINT_DOMAIN_SIZE,
      conditioning: '固定本场 16 个实际作答，并按已锁定混排把每格作答还原到格内轮位；枚举四格各自全部 6 条平衡身份序列的笛卡尔积',
      scheduleIndependentOfIdentity: true
    },
    tests: {
      original: makeTest('原左−原右命中率差 D_原', observed.dOriginal, extreme.dOriginal),
      ear: makeTest('输出左耳−右耳命中率差 D_耳', observed.dEar, extreme.dEar),
      interaction: makeTest('交互差 D_交互', observed.dInteraction, extreme.dInteraction)
    },
    distribution: {
      dOriginal: distributionToList(distributions.dOriginal),
      dEar: distributionToList(distributions.dEar),
      dInteraction: distributionToList(distributions.dInteraction)
    }
  };
}

// 由逐轮记录直接得到完整分析（揭晓渲染、收据、CLI 复算共用此函数）。
export function analyzeCross(rounds) {
  const guessByCell = guessesByCellFromRounds(rounds);
  const hits = hitsFromRounds(rounds);
  const differences = differencesFromHits(hits);
  const random = exactRandomTests(guessByCell, differences);
  return {
    hits,
    rate: differences.rate,
    differences: {
      dOriginal: differences.dOriginal,
      dEar: differences.dEar,
      dInteraction: differences.dInteraction
    },
    guessByCell,
    random
  };
}

// 从下载的结果 JSON（或任意同构收据）复算，返回与交卷时相同的分析。
export function recomputeCross(doc) {
  if (!doc || doc.kind !== 'cross-ear-channel' || !Array.isArray(doc.rounds)) {
    throw Error('不是交叉实验结果记录（缺少 kind=cross-ear-channel 或 rounds）');
  }
  return analyzeCross(doc.rounds);
}
