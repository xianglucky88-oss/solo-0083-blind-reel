// 分带盲听会话：每个频带独立抽取一条 8 轮平衡序列（4 次 A、4 次 B），
// A、B、X 每轮只使用该带对应的素材（A 始终是原 A，B 为该带试验 B，
// X 按隐藏身份引用同一对象）。按带顺序进行，当前带显示给试听者；
// 最后一带交卷前不提供任何成绩或身份信息。
import { balanced } from './order.js';
import { answer } from './answers.js';
import { randomIndex } from './random.js';
import { ROUNDS_PER_BAND } from './significance.js';

export function openBandSession(prepared, random = randomIndex) {
  const bandCount = prepared.bands.length;
  const orders = prepared.bands.map(() => balanced(ROUNDS_PER_BAND, random));
  const guesses = Array.from({ length: bandCount }, () => []);
  let revealed = false;

  const bandIndex = () => guesses.findIndex(list => list.length < ROUNDS_PER_BAND);
  const active = () => !revealed && bandIndex() !== -1;
  function requireActive() { if (!active()) throw Error(revealed ? '听测已交卷' : '当前没有进行中的频带'); }

  function tracksFor(band) {
    return { A: prepared.reference.A, B: prepared.bandsTracks[band] };
  }

  return Object.freeze({
    status() {
      const band = bandIndex();
      return {
        phase: active() ? 'listening' : 'revealed',
        bandCount,
        roundsPerBand: ROUNDS_PER_BAND,
        currentBand: band === -1 ? bandCount - 1 : band,
        currentRound: band === -1 ? ROUNDS_PER_BAND : guesses[band].length
      };
    },
    audio(choice) {
      requireActive();
      if (!['A', 'B', 'X'].includes(choice)) throw Error('未知试听源');
      const band = bandIndex();
      const tracks = tracksFor(band);
      if (choice === 'X') return tracks[orders[band][guesses[band].length]];
      return tracks[choice];
    },
    submit(choice) {
      requireActive();
      const band = bandIndex();
      guesses[band].push(answer(choice));
      if (guesses[band].length === ROUNDS_PER_BAND && band === bandCount - 1) revealed = true;
    },
    // 仅在全部频带交卷后可用；此前调用一律拒绝，不泄露任何成绩。
    result(judge) {
      if (!revealed) throw Error('最后一带交卷前不得揭晓任何成绩');
      const bands = orders.map((order, band) => ({
        band,
        assignments: [...order],
        rounds: order.map((identity, round) => {
          const guess = guesses[band][round];
          return { round: round + 1, guess, identity, correct: guess === identity };
        }),
        correct: guesses[band].filter((guess, round) => guess === order[round]).length
      }));
      const judged = judge(bands.map(row => row.correct));
      return {
        rate: prepared.rate,
        segment: prepared.segment,
        frameLength: prepared.frameLength,
        bandCount,
        frequencyBands: prepared.bands,
        gain: prepared.gain,
        roundsPerBand: ROUNDS_PER_BAND,
        orders: bands.map(row => row.assignments),
        bands: bands.map((row, index) => ({ ...row, ...pickJudgement(judged.rows[index]) })),
        judgement: judged
      };
    }
  });
}

function pickJudgement(row) {
  return { probability: row.probability, critical: row.critical, passed: row.passed };
}
