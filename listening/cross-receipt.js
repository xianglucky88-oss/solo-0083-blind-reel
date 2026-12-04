import { CROSS_CONDITIONS } from './cross-design.js';
import { analyzeCross } from './cross-score.js';

// 交卷时一次性构建完整收据：逐轮记录、锁定随机域、电平/路由记录、成绩与精确概率。
// 全部为可 JSON 序列化的普通数据，供页面揭晓与下载共用同一份结果。
export function buildCrossReceipt(prepared, design, guesses, meta = {}) {
  const labelById = Object.fromEntries(CROSS_CONDITIONS.map(condition => [condition.id, condition]));
  const rounds = guesses.map((guessRecord, index) => {
    const condition = labelById[guessRecord.conditionId];
    return {
      slot: index + 1,
      conditionId: guessRecord.conditionId,
      conditionLabel: condition.label,
      origSide: condition.origSide,
      earSide: condition.earSide,
      sameSide: condition.sameSide,
      cellRound: guessRecord.cellRound,
      guess: guessRecord.guess,
      identity: guessRecord.identity,
      correct: guessRecord.guess === guessRecord.identity
    };
  });

  const analysis = analyzeCross(rounds);
  return {
    kind: 'cross-ear-channel',
    version: 1,
    recordType: meta.recordType ?? 'live',
    note: meta.note ?? '',
    createdAt: new Date().toISOString(),
    title: '耳 × 原声道 交叉盲听结果',
    totalRounds: rounds.length,
    roundsPerCondition: 4,
    correct: rounds.filter(row => row.correct).length,
    rounds,
    design: {
      sequenceDomain: design.sequenceDomain,
      positionChances: design.positionChances,
      sequenceIndices: design.sequenceIndices,
      sequences: design.sequences,
      schedule: design.schedule,
      draw: design.draw
    },
    preparation: prepared.preparation,
    analysis,
    download: { filename: 'cross-ear-channel-result.json' }
  };
}
