import { randomIndex } from './random.js';

// 每个条件 4 轮，X 身份恰为 A、B 各两轮。
export const ROUNDS_PER_CONDITION = 4;
export const SLOT_COUNT = 16;

// 四个交叉条件：id 中首位字母表示“素材的原声道侧”，次位表示“送到的输出耳侧”。
export const CROSS_CONDITIONS = [
  { id: 'OL_EL', origSide: 'L', earSide: 'L', origLabel: '原左', earLabel: '左耳', label: '原左 → 左耳', short: '原左→左耳', sameSide: true },
  { id: 'OL_ER', origSide: 'L', earSide: 'R', origLabel: '原左', earLabel: '右耳', label: '原左 → 右耳', short: '原左→右耳', sameSide: false },
  { id: 'OR_EL', origSide: 'R', earSide: 'L', origLabel: '原右', earLabel: '左耳', label: '原右 → 左耳', short: '原右→左耳', sameSide: false },
  { id: 'OR_ER', origSide: 'R', earSide: 'R', origLabel: '原右', earLabel: '右耳', label: '原右 → 右耳', short: '原右→右耳', sameSide: true }
];
export const CONDITION_IDS = CROSS_CONDITIONS.map(condition => condition.id);
export const CONDITION_BY_ID = Object.fromEntries(CROSS_CONDITIONS.map(condition => [condition.id, condition]));

// 长度 4、A/B 各两轮的全部身份序列，按 A 所在位置的字典序固定排列：
// AABB、ABAB、ABBA、BAAB、BABA、BBAA —— 共 6 种，等概率。
export function balancedSequences(rounds = ROUNDS_PER_CONDITION) {
  if (rounds % 2 !== 0) throw Error('平衡序列要求轮数为偶数');
  const sequences = [];
  const positions = [];
  function walk(start, need) {
    if (need === 0) {
      sequences.push(Array.from({ length: rounds }, (_, index) => positions.includes(index) ? 'A' : 'B'));
      return;
    }
    for (let index = start; index <= rounds - need; index++) {
      positions.push(index);
      walk(index + 1, need - 1);
      positions.pop();
    }
  }
  walk(0, rounds / 2);
  return sequences;
}

export const IDENTITY_SEQUENCES = balancedSequences();
export const SEQUENCE_COUNT = IDENTITY_SEQUENCES.length; // 6，满足“至少四种可能序列”
export const JOINT_DOMAIN_SIZE = SEQUENCE_COUNT ** CROSS_CONDITIONS.length; // 6^4 = 1296

// 每个轮位在开场前取 A 或 B 的机会相同（6 条序列中每个位置恰有 3 个 A、3 个 B）。
export function positionChances(sequences = IDENTITY_SEQUENCES) {
  const rounds = sequences[0].length;
  return Array.from({ length: rounds }, (_, position) => {
    const a = sequences.filter(sequence => sequence[position] === 'A').length;
    return { position: position + 1, chanceA: a / sequences.length, chanceB: (sequences.length - a) / sequences.length };
  });
}

// 事先锁定整场随机设计：
// 1) 四个条件各自独立、等概率抽取 6 条平衡身份序列之一；
// 2) 16 个“条件 × 格内轮位”令牌做均匀混排，决定四个条件轮位的出场顺序，
//    混排只使用独立的随机调用，与身份抽取相互独立（独立于 X）。
export function lockCrossDesign({ random = randomIndex } = {}) {
  const sequenceIndices = {};
  const sequences = {};
  for (const conditionId of CONDITION_IDS) {
    const index = random(SEQUENCE_COUNT);
    if (!Number.isInteger(index) || index < 0 || index >= SEQUENCE_COUNT) throw Error('身份序列随机数越界');
    sequenceIndices[conditionId] = index;
    sequences[conditionId] = IDENTITY_SEQUENCES[index].slice();
  }

  const tokens = [];
  for (const conditionId of CONDITION_IDS) {
    for (let cellRound = 1; cellRound <= ROUNDS_PER_CONDITION; cellRound++) {
      tokens.push({ conditionId, cellRound });
    }
  }
  for (let i = tokens.length - 1; i > 0; i--) {
    const j = random(i + 1);
    if (!Number.isInteger(j) || j < 0 || j > i) throw Error('混排随机数越界');
    [tokens[i], tokens[j]] = [tokens[j], tokens[i]];
  }
  const schedule = tokens.map((token, index) => ({ slot: index + 1, conditionId: token.conditionId, cellRound: token.cellRound }));

  return {
    version: 1,
    roundsPerCondition: ROUNDS_PER_CONDITION,
    slotCount: SLOT_COUNT,
    sequenceDomain: IDENTITY_SEQUENCES.map(sequence => sequence.slice()),
    sequenceCount: SEQUENCE_COUNT,
    jointDomainSize: JOINT_DOMAIN_SIZE,
    positionChances: positionChances(),
    sequenceIndices,
    sequences,
    schedule,
    draw: {
      perCellSequences: SEQUENCE_COUNT,
      sequenceProbability: 1 / SEQUENCE_COUNT,
      cellsIndependent: true,
      jointDomainSize: JOINT_DOMAIN_SIZE,
      jointProbability: 1 / JOINT_DOMAIN_SIZE,
      schedule: '16 个带格内轮位的令牌均匀 Fisher-Yates 混排',
      scheduleIndependentOfIdentity: true,
      rng: random === randomIndex ? 'crypto.getRandomValues 拒绝采样（listening/random.js）' : '注入的确定性随机函数（仅用于核对/演示）'
    }
  };
}
