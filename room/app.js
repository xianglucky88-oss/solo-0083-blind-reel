import { showPair } from './pair-view.js';
import { prepare } from '../listening/prepare.js';
import { openSession } from '../listening/session.js';
import { prepareFade } from '../listening/fade-prepare.js';
import { openFadeSession } from '../listening/fade-session.js';
import { sample } from './sample.js';
import { loadPair } from './pair.js';
import { transport } from './transport.js';
import { reveal } from './results.js';
import { revealFade } from './fade-results.js';
import { exportReceipt } from './export.js';
const el = id => document.getElementById(id);
const audio = transport(), setup = el('setup');
let a, b, session = null, mode = 'normal', rate, listened = new Set();
function setPair(pair, label) {
  showPair(pair, label, { label: el('pair'), start: el('start'), end: el('end') });
  el('fade-start').value = el('start').value;
  el('fade-end').value = el('end').value;
  [a, b] = pair;
}
function syncMode() {
  mode = el('mode').value;
  el('normal-fields').hidden = mode !== 'normal';
  el('fade-fields').hidden = mode !== 'fade';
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
function start(event) {
  event.preventDefault();
  attempt(() => {
    if (mode === 'fade') {
      const ratios = el('ratios').value.split(',').map(value => Number(value.trim()));
      const prepared = prepareFade(a, b, {
        start: Number(el('fade-start').value),
        end: Number(el('fade-end').value),
        ratios,
        budget: Number(el('budget').value)
      });
      session = openFadeSession(prepared);
      rate = prepared.rate;
    } else {
      const prepared = prepare(a, b, { start: Number(el('start').value), end: Number(el('end').value) });
      session = openSession(prepared, Number(el('rounds').value));
      rate = prepared.rate;
    }
    el('result').replaceChildren();
    listened = new Set();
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
el('mode').onchange = () => { syncMode(); };
el('start-form').onsubmit = start;
el('listen').onclick = event => {
  const { source, guess, stop } = event.target.dataset;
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
    if (session.status().phase === 'revealed') {
      const result = session.result();
      if (result.mode === 'fade') revealFade(el('result'), result);
      else reveal(el('result'), result);
    }
    state();
  }
};
el('reset').onclick = () => { audio.stop(); session = null; el('status').textContent = ''; state(); };
el('download').onclick = () => exportReceipt(session.result());
syncMode();
setPair(sample(), '四秒合成片段');
state();
