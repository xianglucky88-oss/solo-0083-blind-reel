import { showPair } from './pair-view.js';
import { prepare } from '../listening/prepare.js';
import { openSession } from '../listening/session.js';
import { sample } from './sample.js';
import { loadPair } from './pair.js';
import { transport } from './transport.js';
import { createMakeupReel } from './reel.js';
import { reveal } from './results.js';
import { exportReceipt } from './export.js';
const el = id => document.getElementById(id);
const audio = transport(), setup = el('setup');
let a, b, session = null, reel = null, rate, listened = new Set();
let mode = 'normal';
function setPair(pair, label) {
  showPair(pair, label, { label: el('pair'), start: el('start'), end: el('end') });
  [a, b] = pair;
}
function renderMakeup(s) {
  el('answer-a').disabled = !s.canAnswer;
  el('answer-b').disabled = !s.canAnswer;
  const strip = el('round-strip');
  strip.hidden = false;
  strip.replaceChildren(...s.rounds.map(r => {
    const chip = document.createElement('span');
    chip.className = `chip ${r.current ? 'current' : ''} ${r.outcome ?? 'pending'}`;
    const mark = r.outcome === 'answered' ? '✓ 已答'
      : r.outcome === 'deferred' ? '⏸ 已搁置'
      : r.outcome === 'abandoned' ? '✕ 弃答'
      : r.current ? (s.pass === 2 ? '补听中' : '进行中')
      : '待经过';
    chip.textContent = `第 ${r.round} 轮 · ${mark}`;
    return chip;
  }));
  el('defer-round').hidden = !(s.phase === 'listening' && s.pass === 1);
  el('abandon-round').hidden = !(s.phase === 'listening' && s.pass === 2);
  el('makeup-hint').hidden = false;
  el('count').textContent = s.phase === 'revealed'
    ? '已揭晓'
    : `第 ${s.round} / ${s.count} 轮 · ${s.pass === 1 ? '首遍顺序听测' : '补听'} · 已答 ${s.answered} / 搁置 ${s.deferred} / 弃答 ${s.abandoned}`;
}
function state() {
  const s = session?.status();
  const active = s?.phase === 'listening';
  setup.disabled = Boolean(active);
  el('listen').disabled = !active;
  el('download').hidden = s?.phase !== 'revealed';
  el('reset').hidden = !active;
  if (mode === 'makeup' && reel && s) { renderMakeup(s); return; }
  el('answer-a').disabled = !active || !listened.has('X');
  el('answer-b').disabled = el('answer-a').disabled;
  el('count').textContent = active ? `第 ${s.answered + 1} / ${s.count} 轮` : s ? '已揭晓' : '待开始';
  el('round-strip').hidden = true;
  el('defer-round').hidden = true;
  el('abandon-round').hidden = true;
  el('makeup-hint').hidden = true;
}
function showResultIfRevealed() {
  if (session.status().phase === 'revealed') reveal(el('result'), session.result());
  state();
}
function start(event) {
  event.preventDefault();
  attempt(() => {
    audio.stop();
    const prepared = prepare(a, b, { start: Number(el('start').value), end: Number(el('end').value) });
    const count = Number(el('rounds').value);
    rate = prepared.rate;
    el('result').replaceChildren();
    listened = new Set();
    if (el('makeup-mode').checked) {
      mode = 'makeup';
      session = openSession(prepared, count, undefined, { makeup: true });
      reel = createMakeupReel({ session, player: audio, rate, onUpdate: () => state() });
    } else {
      mode = 'normal';
      reel = null;
      session = openSession(prepared, count);
    }
    el('status').textContent = '';
    state();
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
el('start-form').onsubmit = start;
el('listen').onclick = event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { source, guess, stop, action } = button.dataset;

  if (mode === 'makeup' && reel) {
    if (stop) { reel.stopPlayback(); el('status').textContent = '已停止并回到片段开头'; return; }
    if (action === 'defer') {
      attempt(() => { reel.defer(); el('status').textContent = '本轮已搁置；首遍结束后将按原轮序补听一次'; });
      return;
    }
    if (action === 'abandon') {
      attempt(() => { reel.abandon(); el('status').textContent = '本轮已最终弃答'; showResultIfRevealed(); });
      return;
    }
    if (source) {
      attempt(async () => {
        const outcome = await reel.listen(source);
        if (outcome?.aborted || outcome?.stale) return;
        el('status').textContent = source === 'X' ? '试听 X：样点已输出，现在可以作答' : `试听 ${source}`;
      });
      return;
    }
    if (guess) {
      attempt(() => { reel.submit(guess); el('status').textContent = '作答已记录并锁定'; showResultIfRevealed(); });
      return;
    }
    return;
  }

  if (stop) audio.stop();
  if (source) {
    const exam = session, round = session.status().answered;
    attempt(async () => {
      if (!await audio.play(exam.audio(source), rate)) return;
      if (session !== exam || exam.status().answered !== round || exam.status().phase !== 'listening') return;
      listened.add(source);
      el('status').textContent = `试听 ${source}`;
      state();
    });
  }
  if (guess) {
    audio.stop(); session.submit(guess); listened = new Set();
    el('status').textContent = '作答已记录';
    if (session.status().phase === 'revealed') reveal(el('result'), session.result());
    state();
  }
};
el('reset').onclick = () => { audio.stop(); reel?.stopPlayback?.(); session = null; reel = null; el('status').textContent = ''; state(); };
el('download').onclick = () => exportReceipt(session.result());
setPair(sample(), '四秒合成片段');
state();
