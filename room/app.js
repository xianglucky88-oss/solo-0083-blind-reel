import { showPair } from './pair-view.js';
import { prepare } from '../listening/prepare.js';
import { openSession } from '../listening/session.js';
import { createHandoffController } from '../listening/handoff.js';
import { sample } from './sample.js';
import { loadPair } from './pair.js';
import { createDeviceGraph } from './transport.js';
import { reveal } from './results.js';
import { exportReceipt } from './export.js';

const el = id => document.getElementById(id);
const setup = el('setup');
const deviceStatus = el('device-status');

let a, b, session = null, handoff = null;
let listened = new Set();

function setPair(pair, label) {
  showPair(pair, label, { label: el('pair'), start: el('start'), end: el('end') });
  [a, b] = pair;
}

function setDeviceMessage(text, isError = false) {
  deviceStatus.textContent = text;
  deviceStatus.classList.toggle('device-error', Boolean(isError));
}

function syncUI() {
  const s = session?.status();
  const active = s?.phase === 'listening';
  const pending = Boolean(handoff?.state.handoffPending);
  const phase = handoff?.state.phase;

  setup.disabled = Boolean(active);
  el('listen').disabled = !active;

  // 必须先听过 X；设备换接未完成时一律禁止交卷。
  const canAnswer = Boolean(active && listened.has('X') && !pending);
  el('answer-a').disabled = !canAnswer;
  el('answer-b').disabled = !canAnswer;

  el('count').textContent = active ? `第 ${s.answered + 1} / ${s.count} 轮` : s ? '已揭晓' : '待开始';
  el('download').hidden = s?.phase !== 'revealed';
  el('reset').hidden = !active;

  el('freeze').disabled = !active || (phase !== 'ready' && phase !== 'live');
  el('connect').disabled = !active || phase !== 'frozen';
}

function start(event) {
  event.preventDefault();
  attempt(() => {
    const prepared = prepare(a, b, { start: Number(el('start').value), end: Number(el('end').value) });
    session = openSession(prepared, Number(el('rounds').value));
    // X 所指的那一路由 session 按本轮固定轮盘解析；控制器与 A/B 共用同一
    // 带宽、声道顺序、时间基与已匹配电平（重采样只做带宽受控转换）。
    handoff = createHandoffController({
      prepared,
      resolveTracks: choice => session.audio(choice),
      createGraph: createDeviceGraph,
      onState: () => syncUI()
    });
    el('result').replaceChildren();
    listened = new Set();
    el('status').textContent = '';
    setDeviceMessage('盲听已开始。需要换输出设备时，先点“① 冻结试听并切换输出设备”。');
    syncUI();
  });
}

async function attempt(action) {
  el('status').textContent = '';
  try { await action(); }
  catch (error) { if (error.name !== 'AbortError') el('status').textContent = error.message; }
}

el('import').onclick = () => attempt(async () => {
  setup.disabled = true;
  try { setPair(await loadPair(el('a').files[0], el('b').files[0]), '已导入两版素材'); }
  finally { syncUI(); }
});
el('demo').onclick = () => attempt(() => setPair(sample(), '四秒合成片段'));
el('start-form').onsubmit = start;

// 试听 A/B/X 与作答按钮都在 #listen 内（事件委托）。
el('listen').onclick = async event => {
  const { source, guess, stop } = event.target.dataset;

  if (stop) {
    handoff?.stop();
    el('status').textContent = '已停止并回到片段开头';
    syncUI();
    return;
  }

  if (source) {
    const exam = session;
    const round = session.status().answered;
    try {
      const result = await handoff.select(source);
      // 异步期间若已放弃/换场或轮次推进，丢弃这次结果。
      if (session !== exam || exam.status().answered !== round || exam.status().phase !== 'listening') return;
      if (result?.queued) {
        el('status').textContent = `已选择 ${source}；新输出连接成功后响起（连接期间的最后一次选择为准）`;
      } else if (result?.ok) {
        listened.add(source);
        el('status').textContent = `试听 ${source}${result.rate ? ` · 新图 ${result.rate} Hz` : ''}`;
      } else {
        el('status').textContent = result?.error || '试听失败';
      }
      syncUI();
    } catch (error) {
      if (error.name !== 'AbortError') el('status').textContent = error.message;
    }
    return;
  }

  if (guess) {
    if (!session) return;
    // 连接未完成不能交本轮答案；状态与失败提示都不携带 X 身份。
    if (handoff?.state.handoffPending) {
      el('status').textContent = '新输出尚未连接完成，不能交本轮答案；请先连接或重试。';
      syncUI();
      return;
    }
    handoff?.stop();
    session.submit(guess);
    listened = new Set();
    el('status').textContent = '作答已记录';
    if (session.status().phase === 'revealed') reveal(el('result'), session.result());
    syncUI();
  }
};

// ① 冻结：以旧播放图最后实际渲染样点固定位置，拆除旧连接。
el('freeze').onclick = async () => {
  if (!handoff) return;
  el('freeze').disabled = true;
  try {
    const snap = await handoff.freeze();
    setDeviceMessage(
      `已冻结在共同选段 ${snap.anchor.toFixed(3)} s 处（位置按旧图最后实际渲染样点计算）。` +
      '请现在切换系统输出设备，换好后点“② 连接新输出并继续”；连接失败可原地重试。'
    );
    el('status').textContent = '试听位置已冻结';
  } catch (error) {
    setDeviceMessage(`冻结失败：${error.message}`, true);
  }
  syncUI();
};

// ② 连接 / 重试：新建 AudioContext，用其实际采样率重建播放图并续播。
el('connect').onclick = async () => {
  if (!handoff) return;
  el('connect').disabled = true;
  setDeviceMessage('正在用新音频上下文连接输出设备…');
  const result = await handoff.connect();
  if (result.ok) {
    if (result.choice) {
      listened.add(result.choice);
      el('status').textContent = `试听 ${result.choice} · 新图 ${result.rate} Hz（冻结位置续播）`;
      setDeviceMessage(`已连接新输出（实际采样率 ${result.rate} Hz），从冻结位置之后第一个可播样点续播 ${result.choice}。`);
    } else {
      el('status').textContent = '新输出已连接，当前保持静音';
      setDeviceMessage(`已连接新输出（实际采样率 ${result.rate} Hz）。冻结时没有正在试听的声音且未作新选择，按规则保持静音；可随时点 A/B/X 试听。`);
    }
  } else {
    setDeviceMessage(`连接失败：${result.error || '未知错误'}。冻结位置保持不变，可再次点“② 连接新输出并继续”重试。`, true);
    el('status').textContent = '新输出连接失败，位置已保留，可重试';
  }
  syncUI();
};

el('reset').onclick = async () => {
  await handoff?.dispose();
  handoff = null;
  session = null;
  listened = new Set();
  el('status').textContent = '';
  el('result').replaceChildren();
  setDeviceMessage('');
  syncUI();
};
el('download').onclick = () => exportReceipt(session.result());

setPair(sample(), '四秒合成片段');
syncUI();
