import { balanced } from './order.js';
import { randomIndex } from './random.js';
import { makeupReceipt } from './receipt.js';

// 盲补听模式会话。
// 开场仍用 balanced() 等概率抽取 A/B 各半的完整轮序，轮盘随即固定。
// 首遍按原轮位顺序逐位经过：每轮可作答（须先确实输出过该轮 X 的样点）
// 或搁置；首遍已答轮位锁定。首遍结束后，所有搁置轮按原顺序各补听一次，
// 补听时可作答或最终弃答。全部轮位作答或弃答后才生成收据。
//
// 本模块只保存规则与轮位状态；播放启动、异步返回与样点输出确认由
// room/reel.js 配合播放器端口处理，晚到的启动不能回写这里的任何状态。
export function openMakeupSession(prepared, count, random = randomIndex) {
  const order = balanced(count, random);
  const segmentLength = Math.max(0, prepared.segment.end - prepared.segment.start);
  const rounds = order.map((identity, index) => ({
    index,
    round: index + 1,
    identity,                 // X 在开场分配给该原轮位的素材，始终不变
    outcome: null,            // null | 'answered' | 'deferred' | 'abandoned'
    guess: null,              // 'A' | 'B'
    pass: 0,                  // 当前/最近一次访问所在遍次（1 首遍，2 补听）
    qualified: false,         // 该轮 X 选段样点是否确实输出过（取得后永久有效）
    bookmark: 0               // 离开该轮时实际播到的选段位置（样点）
  }));
  let pass = 1;
  let cursor = 0;
  let completed = null;
  rounds[0].pass = 1;

  const active = () => completed === null;
  function requireActive() { if (!active()) throw Error('听测已交卷'); }
  function clampBookmark(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(segmentLength, Math.round(n));
  }
  function finish() {
    const rows = rounds.map(r => ({
      round: r.round,
      identity: r.identity,
      guess: r.outcome === 'answered' ? r.guess : null,
      abstained: r.outcome === 'abandoned',
      correct: r.outcome === 'answered' && r.guess === r.identity,
      replayed: r.pass === 2
    }));
    completed = makeupReceipt(rows, prepared);
  }
  function advance() {
    if (pass === 1) {
      // 首遍严格沿原轮位顺序前进。
      if (cursor + 1 < count) {
        cursor += 1;
        rounds[cursor].pass = 1;
        return;
      }
      // 首遍走完：进入补听，队列是全部搁置轮的原顺序。
      const next = rounds.findIndex(r => r.outcome === 'deferred');
      if (next === -1) { finish(); return; }
      pass = 2;
      cursor = next;
      rounds[cursor].pass = 2;
      return;
    }
    // 补听队列只含尚未终结的搁置轮，按原顺序各一次。
    const next = rounds.findIndex((r, i) => i > cursor && r.outcome === 'deferred');
    if (next === -1) finish();
    else { cursor = next; rounds[cursor].pass = 2; }
  }

  return Object.freeze({
    mode: 'makeup',
    status() {
      const current = rounds[cursor] ?? null;
      return {
        mode: 'makeup',
        count,
        phase: active() ? 'listening' : 'revealed',
        pass,
        index: cursor,
        round: cursor + 1,
        qualified: Boolean(current?.qualified),
        canAnswer: active() && Boolean(current?.qualified),
        bookmark: current?.bookmark ?? 0,
        answered: rounds.filter(r => r.outcome === 'answered').length,
        deferred: rounds.filter(r => r.outcome === 'deferred').length,
        abandoned: rounds.filter(r => r.outcome === 'abandoned').length,
        rounds: rounds.map(r => ({
          round: r.round,
          pass: r.pass,
          outcome: r.outcome,
          qualified: r.qualified,
          bookmark: r.bookmark,
          current: r === current
        }))
      };
    },
    audio(choice) {
      requireActive();
      if (!['A', 'B', 'X'].includes(choice)) throw Error('未知试听源');
      const current = rounds[cursor];
      return prepared.tracks[choice === 'X' ? current.identity : choice];
    },
    // 播放器确认该轮 X 的样点确实输出后调用；请求/等待/被取消都不会触发。
    noteXOutput() {
      requireActive();
      rounds[cursor].qualified = true;
    },
    // 搁置首遍轮位：记下离开时实际播到的位置。
    defer(bookmark) {
      requireActive();
      if (pass !== 1) throw Error('补听轮不能搁置，请作答或最终弃答');
      rounds[cursor].bookmark = clampBookmark(bookmark);
      rounds[cursor].outcome = 'deferred';
      advance();
    },
    // 补听轮的最终弃答。
    abandon() {
      requireActive();
      if (pass !== 2) throw Error('首轮轮位只能搁置，补听时才可最终弃答');
      rounds[cursor].outcome = 'abandoned';
      advance();
    },
    submit(guess) {
      requireActive();
      if (!['A', 'B'].includes(guess)) throw Error('请选择 X 与 A 或 B 相同');
      const current = rounds[cursor];
      if (!current.qualified) throw Error('该轮 X 尚未实际播出选段样点，补听前不能作答');
      current.guess = guess;
      current.outcome = 'answered';
      advance();
    },
    result() {
      if (!completed) throw Error('全部轮位作答或弃答后才能揭晓');
      return structuredClone(completed);
    }
  });
}
