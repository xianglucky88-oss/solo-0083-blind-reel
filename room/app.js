import { showPair } from './pair-view.js';
import { prepareBands } from '../listening/band-prepare.js';
import { openBandSession } from '../listening/band-session.js';
import { judgeBands } from '../listening/significance.js';
import { edgesFromHz } from '../listening/bands.js';
import { sample } from './sample.js';
import { loadPair } from './pair.js';
import { transport } from './transport.js';
import { revealBands } from './results.js';
import { downloadJson, downloadCsv } from './export.js';
const el = id => document.getElementById(id);
const audio = transport(), setup = el('setup');
let a, b, session = null, rate, listened = new Set(), lastResult = null, alpha = 0.05;

function setPair(pair, label) {
  showPair(pair, label, { label: el('pair'), start: el('start'), end: el('end') });
  [a, b] = pair;
  suggestEdges();
}

function suggestEdges() {
  const count = Number(el('band-count').value);
  const config = a && b ? { rate: a.rate, length: Math.min(a.channels[0].length, b.channels[0].length) } : null;
  const nyquist = config ? config.rate / 2 : 12000;
  el('edges').value = Array.from({ length: count - 1 }, (_, i) =>
    Math.round(nyquist * (i + 1) / count)).join(', ');
}

function parseEdges(frameLength) {
  const frequencies = el('edges').value.split(',').map(token => Number(token.trim()));
  if (frequencies.some(value => !Number.isFinite(value))) throw Error('分界频率须全部为有效数值');
  return edgesFromHz(frequencies, frameLength, a.rate);
}

function state() {
  const s = session?.status();
  const active = s?.phase === 'listening';
  setup.disabled = Boolean(active);
  el('listen').disabled = !active;
  el('answer-a').disabled = !active || !listened.has('X');
  el('answer-b').disabled = el('answer-a').disabled;
  if (active) {
    el('listen-legend').textContent = `频带 ${s.currentBand + 1} / ${s.bandCount} · 第 ${s.currentRound + 1} / ${s.roundsPerBand} 轮（成绩闭卷）`;
    el('count').textContent = `频带 ${s.currentBand + 1}/${s.bandCount}`;
  } else if (s) {
    el('listen-legend').textContent = '全部频带已交卷';
    el('count').textContent = '已揭晓';
  } else {
    el('listen-legend').textContent = '同位试听';
    el('count').textContent = '待开始';
  }
  el('downloads').hidden = s?.phase !== 'revealed';
  el('reset').hidden = !active;
}

function start(event) {
  event.preventDefault();
  attempt(() => {
    const startSecond = Number(el('start').value), endSecond = Number(el('end').value);
    const commonLength = Math.min(a.channels[0].length, b.channels[0].length);
    const startFrame = Math.round(startSecond * a.rate);
    const endFrame = Math.min(Math.round(endSecond * a.rate), commonLength);
    const edges = parseEdges(endFrame - startFrame);
    alpha = Number(el('alpha').value);
    if (!(alpha > 0 && alpha < 1)) throw Error('总体显著水平须位于 0 与 1 之间');
    const prepared = prepareBands(a, b, { start: startSecond, end: endSecond, edges });
    session = openBandSession(prepared);
    rate = prepared.rate;
    el('result').replaceChildren();
    lastResult = null;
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
el('band-count').onchange = suggestEdges;
el('start-form').onsubmit = start;
el('listen').onclick = event => {
  const { source, guess, stop } = event.target.dataset;
  if (stop) audio.stop();
  if (source) {
    const exam = session, stamp = `${session.status().currentBand}:${session.status().currentRound}`;
    attempt(async () => {
      if (!await audio.play(exam.audio(source), rate)) return;
      const now = session?.status();
      if (session !== exam || !now || `${now.currentBand}:${now.currentRound}` !== stamp) return;
      listened.add(source);
      el('status').textContent = `试听 ${source}`;
      state();
    });
  }
  if (guess) {
    audio.stop(); session.submit(guess); listened = new Set();
    el('status').textContent = session.status().phase === 'listening' ? '作答已记录，进入下一轮' : '作答已记录';
    if (session.status().phase === 'revealed') {
      lastResult = session.result(correct => judgeBands(correct, alpha));
      revealBands(el('result'), lastResult);
    }
    state();
  }
};
el('reset').onclick = () => { audio.stop(); session = null; lastResult = null; el('status').textContent = ''; state(); };
el('download-json').onclick = () => lastResult && downloadJson(lastResult, 'band-blind-result.json');
el('download-csv').onclick = () => lastResult && downloadCsv(lastResult, 'band-blind-rounds.csv');
setPair(sample(), '四秒合成片段');
state();
