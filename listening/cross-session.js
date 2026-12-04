import { CROSS_CONDITIONS } from './cross-design.js';
import { lockCrossDesign } from './cross-design.js';
import { buildCrossReceipt } from './cross-receipt.js';

// 交叉实验会话：
// - 开场即锁定整场设计（四格身份序列独立抽取 + 16 槽混排），之后不可更改；
// - 当前轮的 A、B、X 全部来自同一个条件的路由素材，重听 X 永远是同一身份；
// - status() 只暴露当前条件，不暴露身份与分条件成绩；
// - 16 轮全部作答后才允许 result() 揭晓。
export function openCrossSession(prepared, options = {}) {
  const design = options.design ?? lockCrossDesign({ random: options.random });
  const total = design.schedule.length;
  const guesses = [];
  let completed = null;

  const active = () => guesses.length < total;
  function requireActive() {
    if (!active()) throw Error('交叉听测已交卷');
  }
  const conditionMeta = id => CROSS_CONDITIONS.find(condition => condition.id === id);

  return Object.freeze({
    mode: 'cross',
    status() {
      const answered = guesses.length;
      if (!active()) {
        return { count: total, answered, phase: 'revealed', current: null };
      }
      const slot = design.schedule[answered];
      const meta = conditionMeta(slot.conditionId);
      return {
        count: total,
        answered,
        phase: 'listening',
        current: {
          slot: answered + 1,
          conditionId: slot.conditionId,
          label: meta.label,
          short: meta.short,
          sameSide: meta.sameSide,
          cellRound: slot.cellRound
        }
      };
    },
    audio(choice) {
      requireActive();
      if (!['A', 'B', 'X'].includes(choice)) throw Error('未知试听源');
      const slot = design.schedule[guesses.length];
      const condition = prepared.conditionById[slot.conditionId];
      if (!condition) throw Error('当前条件素材缺失');
      const identity = design.sequences[slot.conditionId][slot.cellRound - 1];
      // 同一轮 A/B/X 共用同一条件；X 按锁定身份取该条件的 A 或 B 路由轨。
      return choice === 'X' ? condition.tracks[identity] : condition.tracks[choice];
    },
    submit(guess) {
      requireActive();
      if (!['A', 'B'].includes(guess)) throw Error('请选择 X 与 A 或 B 相同');
      const slot = design.schedule[guesses.length];
      const identity = design.sequences[slot.conditionId][slot.cellRound - 1];
      guesses.push({
        conditionId: slot.conditionId,
        cellRound: slot.cellRound,
        guess,
        identity,
        correct: guess === identity
      });
      if (!active()) completed = buildCrossReceipt(prepared, design, guesses, options.receiptMeta);
    },
    result() {
      if (!completed) throw Error('所有 16 轮作答后才能揭晓');
      return structuredClone(completed);
    }
  });
}
