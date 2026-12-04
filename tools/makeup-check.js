// 盲补听模式的验收脚本（无浏览器、无第三方依赖）。
//
// 严格复现需求中的四轮验收：
//   固定隐藏轮序 A、A、B、B（注入 random = n => n - 1，Fisher–Yates 全自换）；
//   第 2 轮先播一段 A，在其 X 请求尚未输出样点时搁置；该 X 启动被闸门拖住，
//   直到第 4 轮才“返回”；第 4 轮把试听位置播到另一个位置 Q；
//   补听第 2 轮时先尝试作答（X 未实际播出，必须被拒），随后 X 才实际播出，
//   且 X 必须从第 2 轮搁置位置 P 接上；最终第 2 轮弃答，
//   其余三轮依次答 A、B、B → 三次命中，随机匹配概率 1/6。
//
// 播放器是实现 room/reel.js 端口的脚本化假对象：启动与样点输出由脚本显式驱动，
// 因此“请求等待设备 / 晚到返回 / 取消”都可以确定性地编排。
import { sample } from '../room/sample.js';
import { prepare } from '../listening/prepare.js';
import { openMakeupSession } from '../listening/makeup.js';
import { createMakeupReel } from '../room/reel.js';

const [toneA, toneB] = sample();
const prepared = prepare(toneA, toneB, { start: 0.25, end: 2 });

// 第 2 轮首遍 A 实际播到的位置 P；第 4 轮播到的不同位置 Q；
// 补听第 2 轮 X 输出到 P+4000。均在选段长度 42000 样点之内。
const P = 12000;
const Q = 30000;
const MAKEUP_X_END = P + 4000;

function abortError() {
  const error = new Error('播放启动已取消');
  error.name = 'AbortError';
  return error;
}

function createScriptedPlayer() {
  const calls = [];
  let pos = 0;
  let activeHandle = null;
  const player = {
    calls,
    // 若设置，下一个匹配的 request 会持有启动闸门（模拟等待设备），
    // 测试可调用 call.release() 让该请求“晚到返回”。
    gatePredicate: null,
    position: () => pos,
    stop(reset = true) {
      if (reset) pos = 0;
      if (activeHandle) { activeHandle.call.canceledByStop = true; activeHandle.cancel(); activeHandle = null; }
    },
    request(req) {
      if (Number.isFinite(req.offset)) pos = req.offset;
      const call = {
        req,
        offset: req.offset ?? pos,
        state: 'requested', // requested | output | late-return-cancelled
        outputEnd: null,
        cancelled: false,
        hold: null,
        release: null
      };
      let resolveReady, rejectReady;
      const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
      const handle = {
        call,
        ready,
        position: () => call.outputEnd ?? call.offset,
        cancel() {
          if (call.state === 'output') return; // 已输出的启动保持“响过”的事实
          call.cancelled = true;
          call.state = 'cancelled';
          if (activeHandle === handle) activeHandle = null;
        }
      };
      call._resolve = resolveReady;
      call._reject = rejectReady;
      calls.push(call);
      activeHandle = handle;

      if (player.gatePredicate && player.gatePredicate(call)) {
        let resolveHold;
        call.hold = new Promise(resolve => { resolveHold = resolve; });
        call.release = () => resolveHold();
        call.hold.then(() => {
          // 异步启动的续体在第 4 轮闸门释放时才运行。
          if (call.cancelled) {
            call.state = 'late-return-cancelled';
            call._reject(abortError());
          } else {
            call.state = 'output';
            call.outputEnd = call.offset + 6000;
            pos = call.outputEnd;
            call._resolve();
          }
        });
      }
      return handle;
    },
    // 模拟当前在途启动确实输出了 end 位置之前的选段样点。
    emitActive(end) {
      if (!activeHandle) throw Error('没有在途的播放启动可确认输出');
      const call = activeHandle.call;
      call.state = 'output';
      call.outputEnd = end;
      pos = end;
      call._resolve();
    }
  };
  return player;
}

function flushMicrotasks() {
  return new Promise(resolve => queueMicrotask(() => queueMicrotask(resolve)));
}

export async function runMakeupAcceptance() {
  const checks = [];
  const events = [];
  const check = (label, condition, detail) => {
    checks.push({ label, ok: Boolean(condition), detail: detail === undefined ? null : detail });
    if (!condition) events.push(`断言失败：${label}`);
  };
  const event = (name, detail) => events.push({ name, detail: detail ?? null });

  try {
    const player = createScriptedPlayer();
    const session = openMakeupSession(prepared, 4, n => n - 1);
    const updates = [];
    const reel = createMakeupReel({ session, player, rate: prepared.rate, onUpdate: s => updates.push(s) });

    // —— 第 1 轮（原轮位 1，分配 X=A）：X 确实播出后答 A ——
    {
      const listen = reel.listen('X');
      player.emitActive(4000);
      await listen;
      check('第1轮 X 样点输出后取得作答资格', session.status().canAnswer === true);
      reel.submit('A');
      const st = session.status();
      check('第1轮答 A 锁定并进入第2轮（首遍）', st.pass === 1 && st.round === 2, { pass: st.pass, round: st.round });
      event('round1-answered-A');
    }

    // —— 第 2 轮（原轮位 2，分配 X=A）：先播一段 A ——
    let Ppos;
    {
      const listenA = reel.listen('A');
      player.emitActive(P);
      await listenA;
      Ppos = player.position();
      check('第2轮先播一段 A，游标推进到 P', Ppos === P, { P: Ppos });
      event('round2-play-A', { position: Ppos });
    }

    // —— 请求第 2 轮 X；启动停在等待阶段，尚未输出样点 ——
    let staleCall;
    let staleListen;
    {
      player.gatePredicate = c => c.req.round === 1 && c.req.choice === 'X';
      staleListen = reel.listen('X');
      staleCall = player.calls[player.calls.length - 1];
      player.gatePredicate = null; // 闸门只挂这一次（首遍第2轮的 X）
      check('第2轮 X 请求携带正确轮位与音源', staleCall.req.round === 1 && staleCall.req.choice === 'X', { round: staleCall.req.round, choice: staleCall.req.choice });
      check('第2轮 X 的接续偏移就是 A 段实际播到的 P', staleCall.offset === P, { offset: staleCall.offset, P });
      check('第2轮 X 在搁置前尚未输出样点', staleCall.state === 'requested' && staleCall.outputEnd === null, { state: staleCall.state });
      check('第2轮搁置前没有 X 作答资格', session.status().canAnswer === false);
      event('round2-X-request-pending');
    }

    // —— 在 X 未输出样点时搁置第 2 轮 ——
    {
      const st = reel.defer();
      const r2 = st.rounds[1];
      check('搁置后按原序进入第3轮且仍在首遍', st.pass === 1 && st.round === 3, { pass: st.pass, round: st.round });
      check('第2轮状态为已搁置', r2.outcome === 'deferred');
      check('第2轮书签记录为搁置时实际位置 P', r2.bookmark === P, { bookmark: r2.bookmark });
      check('搁置动作取消了在途 X 启动', staleCall.cancelled === true && staleCall.state === 'cancelled');
      event('round2-deferred', { bookmark: P });
    }

    // —— 第 3 轮（分配 X=B）：正常听 X 后答 B ——
    {
      const listen = reel.listen('X');
      player.emitActive(5000);
      await listen;
      check('第3轮 X 输出后可作答', session.status().canAnswer === true);
      reel.submit('B');
      const st = session.status();
      check('第3轮答 B 后进入第4轮', st.round === 4 && st.pass === 1, { round: st.round });
      event('round3-answered-B');
    }

    // —— 第 4 轮（分配 X=B）：播到与 P 不同的位置 Q ——
    {
      const listenA = reel.listen('A');
      player.emitActive(8000);
      await listenA;
      const listenX = reel.listen('X');
      player.emitActive(Q);
      await listenX;
      const q = player.position();
      check('第4轮播到不同位置 Q', q === Q && q !== P, { P, Q: q });
      check('第4轮 X 输出后可答 B', session.status().canAnswer === true);
      event('round4-played-to-Q', { Q: q });

      // —— 此时才放行第 2 轮那个陈旧 X 请求：它“到第 4 轮才返回” ——
      staleCall.release();
      const staleOutcome = await staleListen;
      await flushMicrotasks();
      check('陈旧请求晚到后被 Reel 识别为取消/陈旧', staleOutcome && (staleOutcome.aborted === true || staleOutcome.stale === true), staleOutcome);
      check('迟来的第2轮 X 启动没有发声', staleCall.state === 'late-return-cancelled' && staleCall.outputEnd === null, { state: staleCall.state });
      check('晚到返回没有改写播放器位置（仍是第4轮的 Q）', player.position() === Q, { now: player.position(), Q });
      check('晚到 X 没有为第2轮取得资格', session.status().rounds[1].qualified === false);
      const soundedStale = player.calls.some(c => c.req.round === 1 && c.req.choice === 'X' && c.state === 'output');
      check('整个过程中第2轮首遍的 X 从未响起', !soundedStale);
      event('stale-round2-X-returned-at-round4', { state: staleCall.state });

      reel.submit('B');
      const st = session.status();
      check('第4轮答 B 后首遍结束并进入补听第2轮', st.pass === 2 && st.round === 2, { pass: st.pass, round: st.round });
      event('first-pass-done-makeup-round2');
    }

    // —— 补听第 2 轮：先尝试作答，X 未实际播出必须被拒 ——
    {
      let error = null;
      try { reel.submit('A'); } catch (e) { error = e; }
      check('补听第2轮在 X 播出前提交 A 被拒绝', Boolean(error) && /X/.test(error.message), { message: error?.message });
      const st = session.status();
      check('被拒后仍停留在补听第2轮且无资格', st.pass === 2 && st.round === 2 && st.canAnswer === false, { pass: st.pass, round: st.round });
      event('makeup-round2-early-answer-rejected');
    }

    // —— 补听第 2 轮选 X：必须从搁置位置 P 接上，实际播出后才解锁作答 ——
    let makeupXCall;
    {
      const listenX = reel.listen('X');
      makeupXCall = player.calls[player.calls.length - 1];
      check('补听第2轮 X 请求的接续偏移等于搁置书签 P', makeupXCall.offset === P, { offset: makeupXCall.offset, P });
      player.emitActive(MAKEUP_X_END);
      await listenX;
      check('补听 X 实际播出后第2轮取得作答资格（搁置前无资格，此刻获得）', session.status().canAnswer === true);
      check('补听 X 确实输出了样点', makeupXCall.state === 'output' && makeupXCall.outputEnd === MAKEUP_X_END);
      event('makeup-round2-X-resumed-at-P', { offset: makeupXCall.offset, end: MAKEUP_X_END });
    }

    // —— 最终把第 2 轮记作弃答 ——
    {
      reel.abandon();
      const st = session.status();
      check('弃答后全部轮位终结并可揭晓', st.phase === 'revealed');
      event('round2-abandoned');
    }

    // —— 揭晓收据：按原轮位列出 X / 实答 / 弃答 ——
    const result = session.result();
    const [r1, r2, r3, r4] = result.rounds;
    check('收据轮数为 4 且按原轮位 1..4 排列', result.count === 4 && result.rounds.map(r => r.round).join(',') === '1,2,3,4');
    check('第1轮：X=A，实答 A，命中', r1.identity === 'A' && r1.guess === 'A' && r1.correct === true, r1);
    check('第2轮：X=A，弃答，不得分', r2.identity === 'A' && r2.guess === null && r2.abstained === true && r2.correct === false, r2);
    check('第3轮：X=B，实答 B，命中', r3.identity === 'B' && r3.guess === 'B' && r3.correct === true, r3);
    check('第4轮：X=B，实答 B，命中', r4.identity === 'B' && r4.guess === 'B' && r4.correct === true, r4);
    check('本场命中数为 3', result.correct === 3, { correct: result.correct });
    check('有效判断 3、弃答 1', result.judged === 3 && result.abstained === 1, { judged: result.judged, abstained: result.abstained });
    check('随机匹配概率为 1/6', typeof result.probability === 'number' && Math.abs(result.probability - 1 / 6) < 1e-12, { probability: result.probability });
    check('收据带模式标记与电平区间快照', result.mode === 'makeup' && result.match && result.match.segment.start === prepared.segment.start);

    // 收据副本修改不得倒写内部会话。
    const copy = session.result();
    copy.rounds[1].guess = 'A';
    copy.correct = 99;
    const again = session.result();
    check('收据副本修改不会倒写内部会话', again.rounds[1].guess === null && again.correct === 3);

    // 页面状态更新次数 > 0 且最后一次为 revealed。
    check('onUpdate 推送过状态且末帧为 revealed', updates.length > 0 && updates.at(-1).phase === 'revealed', { updates: updates.length });

    return {
      ok: checks.every(c => c.ok),
      checks,
      events,
      summary: {
        order: result.rounds.map(r => r.identity),
        rows: result.rounds.map(r => ({ round: r.round, X: r.identity, answer: r.guess ?? '弃答', hit: r.correct })),
        correct: result.correct,
        judged: result.judged,
        abstained: result.abstained,
        probability: result.probability
      },
      calls: player.calls.map(c => ({ round: c.req.round + 1, source: c.req.choice, offset: c.offset, state: c.state }))
    };
  } catch (error) {
    return {
      ok: false,
      checks,
      events,
      fatal: { name: error.name, message: error.message, stack: error.stack?.split('\n').slice(0, 4).join('\n') }
    };
  }
}
