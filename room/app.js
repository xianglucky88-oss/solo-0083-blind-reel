import { showPair } from './pair-view.js';
import { prepare, prepareExam } from '../listening/prepare.js';
import { openSession } from '../listening/session.js';
import { sample } from './sample.js';
import { controlSample } from './control-tone.js';
import { loadPair } from './pair.js';
import { transport } from './transport.js';
import { reveal } from './results.js';
import { exportReceipt } from './export.js';
import { sampleBounds } from '../listening/range.js';
import { validationPositionCombos } from '../listening/layout.js';
const el = id => document.getElementById(id);
const audio = transport(), setup = el('setup');
let a, b, validationPair = null, session = null, rate, pairRate = 24000, listened = new Set();
function setPair(pair, label) {
  const metadata = showPair(pair, label, { label: el('pair'), start: el('start'), end: el('end') });
  if (metadata) pairRate = metadata.rate;
  [a, b] = pair;
}
function syncMinimumOptions(validationCount) {
  const select = el('vmin');
  if (select.dataset.rounds === String(validationCount)) return;
  const wanted = Number(select.value) || validationCount;
  select.replaceChildren();
  for (let minimum = validationCount; minimum >= 1; minimum--) {
    const option = document.createElement('option');
    option.value = String(minimum);
    option.textContent = `至少 ${minimum} 次命中`;
    select.append(option);
  }
  select.value = String(Math.min(wanted, validationCount));
  select.dataset.rounds = String(validationCount);
}
function refreshValidationHint() {
  const enabled = el('validate-enabled').checked;
  el('validation-fields').hidden = !enabled;
  if (!enabled) return;
  const validationCount = Number(el('vrounds').value);
  syncMinimumOptions(validationCount);
  const formalCount = Number(el('rounds').value);
  let sampleText = '';
  const startSeconds = Number(el('start').value), endSeconds = Number(el('end').value);
  if (pairRate && Number.isFinite(startSeconds) && Number.isFinite(endSeconds)) {
    const bounds = sampleBounds({ start: startSeconds, end: endSeconds }, pairRate);
    const sampleCount = bounds.end - bounds.start;
    sampleText = `正式选段 ${sampleCount} 个样点（约 ${(sampleCount / pairRate).toFixed(3)} 秒），对照选段取相同样点数。`;
  }
  let layoutText;
  try {
    const combos = validationPositionCombos(formalCount, validationCount);
    layoutText = combos.length
      ? `合法插入位置组合 ${combos.length} 种，开场时等概率随机选定一种。`
      : `当前正式 ${formalCount} 轮排不下 ${validationCount} 个校验轮（至少需要 ${validationCount * 2} 轮正式轮），请重选。`;
  } catch (error) { layoutText = error.message; }
  el('validation-hint').textContent = `${sampleText} ${layoutText}`.trim();
}
function state() {
  const s = session?.status();
  const active = s?.phase === 'listening';
  // 听测进行中隐藏开场配置（含校验设置与组合数提示），避免任何配置信息反推校验位置；
  // 头部统一进度、同位试听入口、状态与放弃按钮始终可用。
  setup.disabled = Boolean(active);
  setup.hidden = Boolean(active);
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
    const formalSettings = { start: Number(el('start').value), end: Number(el('end').value) };
    const formalCount = Number(el('rounds').value);
    const useValidation = el('validate-enabled').checked;
    let prepared, spec;
    if (!useValidation) {
      prepared = prepare(a, b, formalSettings);
      spec = formalCount;
    } else {
      if (!validationPair) throw Error('已启用校验轮，请先装入或载入一对校验对照素材');
      const validationCount = Number(el('vrounds').value);
      const minimumValidationCorrect = Number(el('vmin').value);
      prepared = prepareExam({
        formal: { pair: [a, b], settings: formalSettings },
        validation: { pair: validationPair, startSeconds: Number(el('vstart').value) }
      });
      spec = { formal: formalCount, validation: validationCount, minimum: minimumValidationCorrect };
    }
    const exam = openSession(prepared, spec);
    session = exam;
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
  try { setPair(await loadPair(el('a').files[0], el('b').files[0]), '已导入两版素材'); refreshValidationHint(); }
  finally { state(); }
});
el('demo').onclick = () => attempt(() => { setPair(sample(), '四秒合成片段'); refreshValidationHint(); });
el('import-validation').onclick = () => attempt(async () => {
  const button = el('import-validation');
  button.disabled = true;
  try {
    validationPair = await loadPair(el('va').files[0], el('vb').files[0]);
    showPair(validationPair, '已装入校验对照素材', { label: el('validation-pair'), start: el('vstart') });
    refreshValidationHint();
  } finally { button.disabled = false; }
});
el('demo-validation').onclick = () => attempt(() => {
  validationPair = controlSample();
  showPair(validationPair, '对照样音（已知易分辨）', { label: el('validation-pair'), start: el('vstart') });
  el('vstart').value = '0';
  refreshValidationHint();
});
el('validate-enabled').addEventListener('change', refreshValidationHint);
el('vrounds').addEventListener('change', refreshValidationHint);
el('rounds').addEventListener('change', refreshValidationHint);
el('start').addEventListener('input', refreshValidationHint);
el('end').addEventListener('input', refreshValidationHint);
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
    if (session.status().phase === 'revealed') reveal(el('result'), session.result());
    state();
  }
};
el('reset').onclick = () => { audio.stop(); session = null; el('status').textContent = ''; state(); };
el('download').onclick = () => exportReceipt(session.result());
setPair(sample(), '四秒合成片段');
refreshValidationHint();
state();
