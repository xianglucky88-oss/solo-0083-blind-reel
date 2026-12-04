import { showPair } from './pair-view.js';
import { prepare } from '../listening/prepare.js';
import { CalibrationError } from '../listening/calibration.js';
import { openSession } from '../listening/session.js';
import { sample } from './sample.js';
import { loadPair } from './pair.js';
import { transport } from './transport.js';
import { reveal } from './results.js';
import { exportReceipt } from './export.js';
import { calibrationUI } from './calibration-ui.js';
const el = id => document.getElementById(id);
const audio = transport(), setup = el('setup');
let a, b, session = null, rate, listened = new Set(), calibrationVerified = false;
const calibration = calibrationUI({
  enabled: el('calibration-enabled'), controls: el('calibration-controls'),
  tolerance: el('tolerance-db'), maxExtra: el('max-extra-db'), slew: el('slew-db'),
  segStart: el('seg-start'), segEnd: el('seg-end'), add: el('seg-add'), clear: el('seg-clear'),
  list: el('seg-list'), report: el('calibration-report'),
  onDirty: () => { calibrationVerified = false; calibration.markStale(); }
});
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
function buildSettings() {
  const settings = { start: Number(el('start').value), end: Number(el('end').value) };
  if (calibration.enabled()) {
    const config = calibration.settings();
    settings.calibration = config;
  }
  return settings;
}
function reportCalibration(error) {
  if (error instanceof CalibrationError) {
    calibration.showReport([error.message, ...error.conflicts.map(c => `· ${c.message}`)], false);
  } else {
    calibration.showReport([error.message], false);
  }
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
// 任何校准参数变更后，之前的校验结果失效（小段增删由 onDirty 处理）
['tolerance-db', 'max-extra-db', 'slew-db'].forEach(id => {
  el(id).addEventListener('change', () => { calibrationVerified = false; calibration.markStale(); });
});
el('calibration-check').onclick = () => attempt(() => {
  if (!calibration.enabled()) throw Error('请先勾选启用 B 轨时变校准');
  if (calibration.segments().length === 0) throw Error('请先添加至少一个互不重叠的校准小段');
  // 完整跑一遍生产管线做预校验，但不开启听测
  const prepared = prepare(a, b, buildSettings());
  const lines = ['校准条件可同时满足：'];
  for (const p of prepared.calibration.plateaus) {
    lines.push(`· ${p.segment}：额外增益 ${p.extraDb.toFixed(2)} dB，处理后 RMS 差 ${p.diffDb.toFixed(2)} dB（容差 ${prepared.calibration.summary.toleranceDb} dB）`);
  }
  lines.push(`全区额外增益 ${prepared.calibration.summary.minExtraDb.toFixed(2)} ~ ${prepared.calibration.summary.maxExtraDb.toFixed(2)} dB，B 峰值 ${prepared.calibration.summary.peak.toFixed(4)}（上限 0.96）`);
  calibration.showReport(lines, true);
  calibrationVerified = true;
});
el('start-form').onsubmit = event => {
  event.preventDefault();
  attempt(() => {
    const settings = buildSettings();
    if (calibration.enabled()) {
      if (calibration.segments().length === 0) throw Error('启用时变校准后必须先选择校准小段');
      if (!calibrationVerified) throw Error('请先通过“开测前校验校准小段”，确认条件可同时满足');
    }
    let prepared;
    try {
      prepared = prepare(a, b, settings);
    } catch (error) {
      // 校准条件相冲：拒绝开启，绝不以未校准波形开测
      calibrationVerified = false;
      reportCalibration(error);
      throw error;
    }
    session = openSession(prepared, Number(el('rounds').value));
    rate = prepared.rate;
    el('result').replaceChildren();
    listened = new Set();
    state();
  });
};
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
state();
