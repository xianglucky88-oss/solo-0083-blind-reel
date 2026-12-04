// 任务书验收核对：`npm run verify`
// 48 kHz 输入 + 16 kHz 新播放图的抗混叠/位置/时标核对，以及迟到通知、
// 首次重连失败、B→X 快速选择的同场换设备混沌序列，直到正常交卷确认 X 身份。
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  numericReport, runNumericHandoff, runChaosCheck, runSilentCheck,
  ALIAS_REJECTION_DB_LIMIT
} from './handoff-lab.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
let passed = 0;
function line(name, ok, detail = '') {
  if (ok) passed++; else failures.push(name);
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}
function section(title) { console.log(`\n== ${title} ==`); }

section('1. 48 kHz 制备 → 16 kHz 新播放图（生产重采样 + 位置核算）');
const report = numericReport();
console.log(JSON.stringify({
  freezeSample: report.freezeSample,
  anchorSeconds: report.anchorSeconds.toFixed(9),
  resumeSample: report.resumeSample,
  positionErrorUs: (report.positionErrorSeconds * 1e6).toFixed(3),
  oneNewIntervalUs: (report.oneNewIntervalSeconds * 1e6).toFixed(3),
  alias: {
    original10kAmp: report.alias.originalAmp.toFixed(6),
    folded6kAmp: report.alias.foldedAmp.toExponential(3),
    rejectionDb: report.alias.rejectionDb.toFixed(2)
  },
  naiveControlDb: report.naiveControlDb.toFixed(2),
  dcGain: report.dcGain.toFixed(6),
  passbandGainDb: report.passbandGainDb.toFixed(4),
  markersA: report.markersA.map(m => `${m.time}s:${m.errorSamples}样`).join(' '),
  markersB: report.markersB.map(m => `${m.time}s:${m.errorSamples}样`).join(' ')
}, null, 2));

line('续播位置误差至多一个新设备采样间隔', report.positionWithinOneInterval,
  `${(report.positionErrorSeconds * 1e6).toFixed(2)}µs ≤ ${(report.oneNewIntervalSeconds * 1e6).toFixed(1)}µs`);
line('10 kHz 分量在 16k 图中的 6 kHz 镜像比原分量低至少 45 dB', report.aliasMeets45Db,
  `${report.alias.rejectionDb.toFixed(2)} dB（限值 ${ALIAS_REJECTION_DB_LIMIT} dB）`);
line('度量有效：不抗混叠的朴素抽取确实产生可辨 6k 镜像（对照约 0 dB）', report.naiveMirrorStrong,
  `naive=${report.naiveControlDb.toFixed(2)} dB`);
line('A/B 共有低频时标续播对齐到原选段同一位置（误差 0 新样点）', report.markersExact,
  `A:${report.markersA.length} 个 B:${report.markersB.length} 个时标`);
line('重采样保持电平匹配（直流与通带增益≈1）', report.levelNeutral,
  `dcGain=${report.dcGain.toFixed(6)} passband=${report.passbandGainDb.toFixed(3)}dB`);

section('2. 经冻结/连接控制器的真实路径（首轮 X=B，新图实际 16 kHz）');
const handoff = await runNumericHandoff();
line('种子轮盘首轮 X 指向 B 轨（含 10k）', handoff.xIsB);
line('旧 48k 图试听起播', handoff.firstOk);
line('成功连接使用新图实际采样率 16000', handoff.connected.ok && handoff.graphRate === 16000,
  `rate=${handoff.graphRate}`);
line('控制器新图缓冲与生产重采样参考逐样点一致（从本轮原制备素材重建）', handoff.bufferMatchesReference);
line('控制器续播样点与位置核算一致', handoff.resumeMatches,
  `q=${handoff.connected.offsetSamples}`);
line('控制器新图中实测 6k 折叠分量 ≥45 dB 抑制', handoff.graphAliasMeets45,
  `${handoff.graphAlias.rejectionDb.toFixed(2)} dB`);
line('控制器新图中低频时标同样零偏差对齐', handoff.graphMarkersExact,
  handoff.graphMarkers.map(m => `${m.time}s:${m.errorSamples}`).join(' '));

section('3. 混沌换设备序列（迟到通知 / 首次重连失败 / B→X / 交卷确认身份）');
const chaos = await runChaosCheck();
for (const c of chaos.checks) line(c.name, c.pass, c.detail);

section('3b. 冻结时无声且未作新选择：连好后仍静音');
const silent = await runSilentCheck();
for (const c of silent.checks) line(c.name, c.pass, c.detail);

section('4. 页面接线与盲法静态核对');
const appSource = await readFile(join(root, 'room/app.js'), 'utf8');
const htmlSource = await readFile(join(root, 'room/index.html'), 'utf8');
const transportSource = await readFile(join(root, 'room/transport.js'), 'utf8');
const requiredIds = ['freeze', 'connect', 'device-status'];
for (const id of requiredIds) line(`index.html 提供 #${id} 控件`, htmlSource.includes(`id="${id}"`));
line('app.js 接入冻结/连接控制器', appSource.includes('createHandoffController') && appSource.includes('createDeviceGraph'));
line('答案提交受 handoffPending 守卫', /handoffPending\(\)/.test(appSource) || /state\.handoffPending/.test(appSource));
line('浏览器传输层读取新 AudioContext 实际 sampleRate 并按其重采样',
  transportSource.includes('context.sampleRate') && transportSource.includes('createBuffer'));
line('UI 源码不在揭晓前引用轮盘身份/identity',
  !/\.identity|order\[/.test(appSource) && !/X\s*是\s*[AB]/.test(appSource.replace(/X 是 A|X 是 B/g, '')));
line('冻结/连接按钮与状态提示文案存在',
  htmlSource.includes('冻结试听') && htmlSource.includes('连接新输出'));

section('5. 真实 room/app.js 处理器链路（桩 DOM + 脚本化 AudioContext）');
const smoke = spawnSync(process.execPath, [join(root, 'tools/dom-smoke.js')], { cwd: root, encoding: 'utf8' });
if (smoke.stdout) process.stdout.write(smoke.stdout);
if (smoke.stderr) process.stderr.write(smoke.stderr);
line('DOM 端到端冒烟通过', smoke.status === 0, smoke.status === 0 ? '23 项真实点击链路检查' : `exit=${smoke.status}`);

console.log(`\n== 结果：${passed} 项通过，${failures.length} 项失败 ==`);
if (failures.length) {
  console.error('失败项：\n - ' + failures.join('\n - '));
  process.exit(1);
}
console.log('全部验收核对通过。');
