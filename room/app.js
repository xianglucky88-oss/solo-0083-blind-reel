import { showPair } from './pair-view.js';
import { prepare } from '../listening/prepare.js';
import { openSession } from '../listening/session.js';
import { normalizeRule, legalSequenceCount } from '../listening/run-rules.js';
import { combinations } from '../listening/combinations.js';
import { sample } from './sample.js';
import { loadPair } from './pair.js';
import { transport } from './transport.js';
import { reveal } from './results.js';
import { exportReceipt } from './export.js';
import { initPlanner } from './planner-view.js';
const el = id => document.getElementById(id);
const audio = transport(), setup = el('setup');
let a, b, session = null, rate, listened = new Set();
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
function readStartRule() {
  const count = Number(el('rounds').value);
  if (el('rule-mode').value !== 'run-cap') return { mode: 'balance' };
  const maxRun = Number(el('max-run').value);
  normalizeRule(count, maxRun); // 无解设置在此抛出，开场前拦截
  return { mode: 'run-cap', maxRun };
}
function syncCapVisibility() {
  el('cap-field').hidden = el('rule-mode').value !== 'run-cap';
}
function refreshRulePreview() {
  const output = el('rule-preview');
  try {
    const count = Number(el('rounds').value);
    if (el('rule-mode').value !== 'run-cap') {
      output.textContent = `旧平衡模式：${combinations(count, count / 2)} 种平衡轮序，全部等概率`;
      return;
    }
    const { maxRun } = normalizeRule(count, el('max-run').value);
    const total = legalSequenceCount(count, maxRun);
    output.textContent = `满足规则的完整轮序共 ${total.toString()} 条，每条抽取机会相同`;
  } catch (error) {
    output.textContent = `设置无解，开场会被挡住：${error.message}`;
  }
}
function start(event) {
  event.preventDefault();
  attempt(() => {
    const rule = readStartRule();
    const prepared = prepare(a, b, { start: Number(el('start').value), end: Number(el('end').value) });
    session = openSession(prepared, Number(el('rounds').value), rule);
    rate = prepared.rate;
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
el('start-form').onsubmit = start;
el('rule-mode').addEventListener('change', () => { syncCapVisibility(); refreshRulePreview(); });
el('max-run').addEventListener('input', refreshRulePreview);
el('rounds').addEventListener('change', refreshRulePreview);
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
    if (session.status().phase === 'revealed') reveal(el('result'), session.result());
    state();
  }
};
el('reset').onclick = () => { audio.stop(); session = null; el('status').textContent = ''; state(); };
el('download').onclick = () => exportReceipt(session.result());
setPair(sample(), '四秒合成片段');
syncCapVisibility();
refreshRulePreview();
initPlanner();
state();
