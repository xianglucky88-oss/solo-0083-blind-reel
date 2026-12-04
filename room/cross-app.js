import { prepareCross } from '../listening/cross-prepare.js';
import { openCrossSession } from '../listening/cross-session.js';
import { crossSample } from './cross-sample.js';
import { loadPair } from './pair.js';
import { showPair } from './pair-view.js';
import { transport } from './transport.js';
import { renderCrossReveal } from './cross-results.js';
import { exportDoc } from './export.js';

// 交叉实验（原声道侧 × 输出耳侧，四条件 × 四轮 = 16 轮）页面控制器。
// 身份与分条件成绩在全部作答前不进入任何 DOM 文本；当前条件可以显示。
export function initCross(doc) {
  const el = id => doc.getElementById(id);
  const audio = transport();
  const setup = el('x-setup');

  let pair = crossSample();
  let session = null;
  let rate = pair[0].rate;
  let listened = new Set();
  let lastResult = null;

  function setPair(nextPair, label) {
    showPair(nextPair, label, { label: el('x-pair'), start: el('x-start'), end: el('x-end') });
    pair = nextPair;
  }

  function state() {
    const status = session?.status();
    const active = status?.phase === 'listening';
    setup.disabled = Boolean(active);
    el('x-listen-a').disabled = !active;
    el('x-listen-b').disabled = !active;
    el('x-listen-x').disabled = !active;
    el('x-stop').disabled = !active;
    el('x-answer-a').disabled = !active || !listened.has('X');
    el('x-answer-b').disabled = el('x-answer-a').disabled;
    el('x-download').hidden = status?.phase !== 'revealed';
    el('x-reset').hidden = !active;
    const badge = el('x-condition');
    if (active) {
      badge.textContent = `第 ${status.answered + 1} / ${status.count} 轮 · 当前条件：${status.current.label}（条件可显示，X 身份保密）`;
    } else if (status?.phase === 'revealed') {
      badge.textContent = '16 轮已全部作答，身份与分条件成绩已在下方揭晓';
    } else {
      badge.textContent = '尚未开始：开始后只显示当前条件，身份与分条件成绩留到全部作答后';
    }
  }

  async function attempt(action) {
    el('x-status').textContent = '';
    try {
      await action();
    } catch (error) {
      if (error.name !== 'AbortError') el('x-status').textContent = error.message;
    }
  }

  el('x-import').addEventListener('click', () => attempt(async () => {
    setup.disabled = true;
    try {
      const loaded = await loadPair(el('x-a').files[0], el('x-b').files[0]);
      if (loaded.some(source => source.channels.length !== 2)) {
        throw Error('交叉实验要求两份都是立体声 WAV（含左右原声道）');
      }
      setPair(loaded, '已装入两份立体声素材');
    } finally {
      state();
    }
  }));

  el('x-demo').addEventListener('click', () => attempt(() => {
    setPair(crossSample(), '四秒立体声交叉样音');
    el('x-status').textContent = '已载入内置立体声样音，可直接设定选段并开始';
  }));

  el('x-start-form').addEventListener('submit', event => {
    event.preventDefault();
    attempt(() => {
      const prepared = prepareCross(pair[0], pair[1], {
        start: Number(el('x-start').value),
        end: Number(el('x-end').value)
      });
      session = openCrossSession(prepared);
      rate = prepared.rate;
      lastResult = null;
      listened = new Set();
      el('x-result').replaceChildren();
      el('x-status').textContent = '随机设计已锁定：四条件各 4 轮、A/B 各两轮，混排独立于 X';
      state();
    });
  });

  el('x-listen').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || !el('x-listen').contains(button)) return;
    const { xSource: source, xStop: stop, xGuess: guess } = button.dataset;

    if (stop) audio.stop();

    if (source) {
      const exam = session;
      const round = session?.status().answered;
      attempt(async () => {
        if (!exam) return;
        if (!await audio.play(exam.audio(source), rate)) return;
        if (session !== exam || exam.status().answered !== round || exam.status().phase !== 'listening') return;
        listened.add(source);
        el('x-status').textContent = `试听 ${source} · ${exam.status().current.label}`;
        state();
      });
    }

    if (guess) {
      audio.stop();
      session.submit(guess);
      listened = new Set();
      el('x-status').textContent = '作答已记录，进入下一轮';
      if (session.status().phase === 'revealed') {
        // 揭晓与下载共用这同一份本次结果对象。
        lastResult = session.result();
        renderCrossReveal(el('x-result'), lastResult);
      }
      state();
    }
  });

  el('x-reset').addEventListener('click', () => {
    audio.stop();
    session = null;
    lastResult = null;
    listened = new Set();
    el('x-status').textContent = '';
    el('x-result').replaceChildren();
    state();
  });

  el('x-download').addEventListener('click', () => {
    if (lastResult) exportDoc(lastResult, lastResult.download?.filename ?? 'cross-ear-channel-result.json');
  });

  doc.defaultView?.addEventListener('blind:mode-change', event => {
    if (event.detail !== 'cross') audio.stop();
  });

  setPair(pair, '四秒立体声交叉样音（可换成本地 WAV）');
  state();
}
