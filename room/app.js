import { showPair } from './pair-view.js';
import { prepare } from '../listening/prepare.js';
import { openSession } from '../listening/session.js';
import { sample } from './sample.js';
import { loadPair } from './pair.js';
import { transport } from './transport.js';
import { reveal } from './results.js';
import { exportReceipt } from './export.js';
const el = id => document.getElementById(id);
const audio = transport(), setup = el('setup');
let a, b, session = null, rate;
function setPair(pair, label) {
  showPair(pair, label, { label: el('pair'), start: el('start'), end: el('end') });
  [a, b] = pair;
}
function describe(seen) {
  return '已试听覆盖 ' + ['A', 'B', 'X'].map(choice => `${choice} ${(seen[choice].ms / 1000).toFixed(2)}s`).join(' · ');
}
function state() {
  const s = session?.status();
  const active = s?.phase === 'listening';
  setup.disabled = Boolean(active);
  el('listen').disabled = !active;
  el('answer-a').disabled = !active;
  el('answer-b').disabled = !active;
  el('count').textContent = active ? `第 ${s.answered + 1} / ${s.count} 轮` : s ? '已揭晓' : '待开始';
  el('coverage').textContent = active ? describe(s.coverage) : '';
  el('download').hidden = s?.phase !== 'revealed';
  el('reset').hidden = !active;
}
function minimums() {
  const fields = ['A', 'B', 'X'].map(choice => el('minimum-' + choice.toLowerCase()));
  const values = fields.map(input => Number(input.value));
  if (values.some(value => !Number.isFinite(value) || value < 0)) throw Error('最低试听毫秒须为非负数');
  return { A: values[0], B: values[1], X: values[2] };
}
function start(event) {
  event.preventDefault();
  attempt(() => {
    const prepared = prepare(a, b, { start: Number(el('start').value), end: Number(el('end').value) });
    session = openSession(prepared, Number(el('rounds').value), undefined, minimums());
    rate = prepared.rate;
    el('result').replaceChildren();
    audio.stop();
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
  const { source, guess, stop } = event.target.dataset;
  if (stop) { audio.stop(); state(); return; }
  if (source && session) {
    const exam = session, round = exam.status().answered;
    attempt(async () => {
      if (!await audio.play(exam.audio(source), rate, source, exam.space())) return;
      if (session !== exam || exam.status().answered !== round || exam.status().phase !== 'listening') return;
      el('status').textContent = `试听 ${source}`;
      state();
    });  }
  if (guess && session) {
    const exam = session;
    attempt(() => {
      exam.submit(guess, { flush: audio.flush, stop: () => audio.stop() });
      el('status').textContent = '作答已记录';
      if (session.status().phase === 'revealed') reveal(el('result'), session.result());
      state();
    });
  }
};
el('reset').onclick = () => { audio.stop(); session = null; el('status').textContent = ''; state(); };
el('download').onclick = () => exportReceipt(session.result());
setInterval(() => {
  if (session?.status().phase !== 'listening') return;
  audio.flush();
  state();
}, 100);
setPair(sample(), '四秒合成片段');
state();
