// 盲补听模式的交互编排：把 listening/makeup.js 的轮位规则与播放器端口
// 接起来。本模块不碰 DOM，也不直接依赖 WebAudio——页面注入 room/transport.js
// 的播放器，验收脚本注入带闸门的假播放器，二者实现同一端口：
//
//   player.request({ tracks, rate, offset, choice, round }) -> handle
//     handle.ready   Promise，样点确实输出后 resolve；
//                    启动被取消或被更新请求取代时以 AbortError reject
//     handle.cancel()
//     handle.position() ->  当前选段内已播到的样点位置
//   player.position() -> 播放器当前游标（样点）
//   player.stop(reset = true)
//
// 关键不变量：只有“当前轮位、当前代次”的 X 启动在样点真正输出后，
// 才会调用 session.noteXOutput()；离开轮位时未输出样点的启动即使晚到，
// 也不会发声、不回写任何轮位的位置或资格。
export function createMakeupReel({ session, player, rate, onUpdate }) {
  let tokens = 0;
  let activeHandle = null;
  let visitStarted = false;   // 本次进入轮位后是否已发起过播放

  const emit = () => { if (onUpdate) onUpdate(session.status()); };
  const status = () => session.status();

  function cancelActive() {
    const handle = activeHandle;
    activeHandle = null;
    if (handle && typeof handle.cancel === 'function') {
      try { handle.cancel(); } catch { /* 播放器已失效不影响轮位流转 */ }
    }
  }

  async function listen(choice) {
    const st = session.status();
    if (st.phase !== 'listening') throw Error('听测已交卷');
    if (!['A', 'B', 'X'].includes(choice)) throw Error('未知试听源');
    const roundIndex = st.index;
    // 首次选路接上该轮位的入口书签（首遍为选段起点 0；补听为搁置位置）；
    // 同一次访问内切换 A/B/X 则跟随播放器的实时同位游标。
    const offset = visitStarted ? player.position() : st.bookmark;
    visitStarted = true;
    const token = ++tokens;
    const handle = player.request({
      tracks: session.audio(choice),
      rate,
      offset,
      choice,
      round: roundIndex
    });
    activeHandle = handle;
    try {
      await handle.ready;
      // 晚到返回、已离开轮位或已有更新启动：一律视为陈旧结果。
      if (token !== tokens || session.status().index !== roundIndex) return { stale: true };
      if (choice === 'X') session.noteXOutput();
      emit();
      return { ok: true };
    } catch (error) {
      if (error && error.name === 'AbortError') return { aborted: true };
      throw error;
    } finally {
      if (activeHandle === handle) activeHandle = null;
    }
  }

  function settleNavigation() {
    tokens += 1;
    cancelActive();
    if (player && typeof player.stop === 'function') player.stop(true);
    visitStarted = false;
  }

  function submit(guess) {
    const st = session.status();
    if (st.phase !== 'listening') throw Error('听测已交卷');
    if (!st.canAnswer) throw Error('该轮 X 尚未实际播出选段样点，须等 X 播出后才能作答');
    settleNavigation();
    session.submit(guess); // 会话侧再次校验资格与取值
    emit();
    return session.status();
  }

  function defer() {
    const st = session.status();
    if (st.phase !== 'listening') throw Error('听测已交卷');
    if (st.pass !== 1) throw Error('补听轮不能搁置，请作答或最终弃答');
    const bookmark = Number.isFinite(player.position()) ? player.position() : st.bookmark;
    settleNavigation();
    session.defer(bookmark); // 书签在停止/取消前读取的实际播到位置
    emit();
    return session.status();
  }

  function abandon() {
    const st = session.status();
    if (st.phase !== 'listening') throw Error('听测已交卷');
    if (st.pass !== 2) throw Error('首轮轮位只能搁置，补听时才可最终弃答');
    settleNavigation();
    session.abandon();
    emit();
    return session.status();
  }

  function stopPlayback() {
    cancelActive();
    if (player && typeof player.stop === 'function') player.stop(true);
  }

  return { status, listen, submit, defer, abandon, stopPlayback };
}
