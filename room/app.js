import { showPair } from './pair-view.js';
import { prepare } from '../listening/prepare.js';
import { openSession } from '../listening/session.js';
import { sample } from './sample.js';
import { loadPair } from './pair.js';
import { transport } from './transport.js';
import { reveal } from './results.js';
import { exportReceipt } from './export.js';
import { seekOriginal, originalAtCompact, formatClock } from '../listening/compact.js';
const el = id => document.getElementById(id);
const audio = transport(), setup = el('setup');
let a, b, session = null, rate, prepared = null, listened = new Set();

function setPair(pair, label) {
  showPair(pair, label, { label: el('pair'), start: el('start'), end: el('end') });
  [a, b] = pair;
}
function state() {
  const s = session?.status();
  const active = s?.phase === 'listening';
  setup.disabled = Boolean(active);
  el('listen').disabled = !active;
  el('answer-a').disabled = !active || !listened.has('X');
  el('answer-b').disabled = el('answer-a').disabled;
  el('count').textContent = active ? `第 ${s.answered + 1} / ${s.count} 轮` : s ? '已揭晓' : '待开始';
  el('download').hidden = s?.phase !== 'revealed';
  el('reset').hidden = !active;
}
function compactOptionsFromForm() {
  return {
    enabled: el('compact-enabled').checked,
    threshold: Number(el('compact-threshold').value),
    minSilence: Number(el('compact-min').value),
    guard: Number(el('compact-guard').value),
    minReduction: Number(el('compact-min-reduction').value)
  };
}
function syncCompactInputs() {
  const enabled = el('compact-enabled').checked;
  for (const id of ['compact-threshold', 'compact-min', 'compact-guard', 'compact-min-reduction']) {
    el(id).disabled = !enabled;
  }
}
// 界面只按“当前播放缓冲位置 + 共同映射”显示原素材时间；
// A/B/X 共用同一游标与同一份映射，因此时间显示不可能暴露 X 的身份。
function paintPosition() {
  const output = el('position');
  if (!output) return;
  if (!session || !prepared) { output.textContent = '0:00.000'; return; }
  const compactSample = audio.positionSeconds() * prepared.rate;
  const local = prepared.compact
    ? originalAtCompact(prepared.compact, compactSample)
    : Math.min(compactSample, prepared.segment.end - prepared.segment.start);
  output.textContent = formatClock((prepared.segment.start + local) / prepared.rate);
}
setInterval(paintPosition, 100);

function start(event) {
  event.preventDefault();
  attempt(() => {
    const compact = compactOptionsFromForm();
    prepared = prepare(a, b, { start: Number(el('start').value), end: Number(el('end').value), compact });
    session = openSession(prepared, Number(el('rounds').value));
    rate = prepared.rate;
    audio.stop();
    const seekInput = el('seek-time');
    seekInput.min = String(prepared.segment.start / rate);
    seekInput.max = String(prepared.segment.end / rate);
    seekInput.value = String(prepared.segment.start / rate);
    el('result').replaceChildren();
    listened = new Set();
    if (prepared.compact) {
      const p = prepared.compact;
      el('status').textContent = `静音紧缩已开启：${p.cuts.length} 处共同等待，A/B 同区间共压减 ${p.reductionSeconds.toFixed(3)} 秒；试听 ${p.originalSeconds.toFixed(2)} → ${p.processedSeconds.toFixed(2)} 秒`;
    }
    state();
    paintPosition();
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
  finally { state(); }
});
el('demo').onclick = () => attempt(() => setPair(sample(), '四秒合成片段'));
el('compact-enabled').onchange = syncCompactInputs;
el('start-form').onsubmit = start;
el('seek-form').onsubmit = event => {
  event.preventDefault();
  attempt(() => {
    if (!session || !prepared) throw Error('请先开始听测');
    const wanted = Number(el('seek-time').value);
    if (!Number.isFinite(wanted)) throw Error('请输入有效的原素材时间（秒）');
    const startSeconds = prepared.segment.start / rate;
    const endSeconds = prepared.segment.end / rate;
    if (wanted < startSeconds - 1e-9 || wanted > endSeconds + 1e-9) {
      throw Error(`跳转时间须在选区 ${startSeconds.toFixed(3)}–${endSeconds.toFixed(3)} 秒（原素材时间）内`);
    }
    if (prepared.compact) {
      const local = Math.round(wanted * rate) - prepared.segment.start;
      const target = seekOriginal(prepared.compact, local);
      audio.seek(target.compact / rate);
      if (target.skipped) {
        const landedSeconds = (prepared.segment.start + target.original) / rate;
        el('status').textContent = `目标位于已删等待，已落到其后第一个保留样点（原时间 ${formatClock(landedSeconds)}）`;
      } else if (target.ended) {
        el('status').textContent = '该位置之后已无保留样点，按到达末尾处理';
      }
    } else {
      audio.seek(wanted - startSeconds);
    }
    paintPosition();
  });
};
el('listen').onclick = event => {
  const { source, guess, stop } = event.target.dataset;
  if (stop) audio.stop();
  if (source) {
    const exam = session, round = session.status().answered;
    attempt(async () => {
      if (!await audio.play(exam.audio(source), rate)) return;
      // 过时的启动不得把游标或轮次状态带偏：会话、轮次或阶段已变就忽略。
      if (session !== exam || exam.status().answered !== round || exam.status().phase !== 'listening') return;
      listened.add(source);
      el('status').textContent = `试听 ${source}`;
      state();
      paintPosition();
    });
  }
  if (guess) {
    audio.stop(); session.submit(guess); listened = new Set();
    el('status').textContent = '作答已记录';
    if (session.status().phase === 'revealed') reveal(el('result'), session.result());
    state();
    paintPosition();
  }
};
el('reset').onclick = () => {
  audio.stop(); session = null; prepared = null;
  el('status').textContent = ''; el('position').textContent = '0:00.000'; state();
};
el('download').onclick = () => exportReceipt(session.result());
setPair(sample(), '四秒合成片段');
syncCompactInputs();
state();
