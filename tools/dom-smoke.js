// 真实 room/app.js 的接线冒烟：用最小 DOM 桩和脚本化 AudioContext 执行
// 页面模块，按真实按钮处理器走一遍：开始 → 试听 X → 冻结 → 连接期间 B→X →
// 未连接时作答被拦 → 重连成功续播 → 四轮正常交卷 → 揭晓 → 放弃本场。
// 不依赖浏览器/第三方依赖。运行：node tools/dom-smoke.js

const failures = [];
let passed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log(`  PASS  ${name}${detail ? `  — ${detail}` : ''}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail ? `  — ${detail}` : ''}`); }
}
const tick = () => new Promise(resolve => setTimeout(resolve, 5));

// ---- 最小 DOM 桩 ----
class ClassList {
  constructor() { this.set = new Set(); }
  add(...names) { names.forEach(n => this.set.add(n)); }
  remove(...names) { names.forEach(n => this.set.delete(n)); }
  toggle(name, force) {
    const on = force === undefined ? !this.set.has(name) : Boolean(force);
    if (on) this.set.add(name); else this.set.delete(name);
    return on;
  }
  contains(name) { return this.set.has(name); }
}
class El {
  constructor(tag = 'div', id = '') {
    this.tagName = String(tag).toUpperCase();
    this.id = id;
    this.children = [];
    this._text = '';
    this.dataset = {};
    this.classList = new ClassList();
    this.disabled = false;
    this.hidden = false;
    this.value = '';
    this.files = [];
    this.style = {};
    this.onclick = null;
    this.onsubmit = null;
  }
  get textContent() {
    if (this._text !== '') return this._text;
    return this.children.map(child => child.textContent).join('');
  }
  set textContent(value) { this._text = String(value); this.children = []; }
  append(...kids) { for (const kid of kids) { kid.parentNode = this; this.children.push(kid); } }
  replaceChildren(...kids) { this.children = [...kids]; }
  addEventListener() {}
  click(event = {}) { return this.onclick?.({ target: this, preventDefault() {}, ...event }); }
}
const registry = new Map();
const documentStub = {
  getElementById(id) {
    if (!registry.has(id)) registry.set(id, new El('div', id));
    return registry.get(id);
  },
  createElement(tag) { return new El(tag); }
};
globalThis.document = documentStub;

// ---- 脚本化 Web Audio 桩：每个新 AudioContext 代表一次新连接的实际设备率 ----
const contextRates = [48000, 16000, 16000, 16000];
const contexts = [];
const sources = [];
class FakeSource {
  constructor(context) { this.context = context; }
  connect() {}
  start(when, offset) { this.startAt = when; this.offsetSeconds = offset; sources.push(this); }
  stop() { this.stopped = true; }
  disconnect() {}
}
class FakeAudioContext {
  constructor() {
    this.sampleRate = contextRates.shift() ?? 48000;
    this.state = 'running';
    this.currentTime = 0;
    this.destination = {};
    this.closed = false;
    contexts.push(this);
  }
  advance(seconds) { this.currentTime += seconds; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  close() { this.closed = true; return Promise.resolve(); }
  createBuffer(channels, length, rate) {
    return { numberOfChannels: channels, length, sampleRate: rate, duration: length / rate,
      copyToChannel() {} };
  }
  createBufferSource() { return new FakeSource(this); }
}
globalThis.AudioContext = FakeAudioContext;

// ---- 加载真实页面模块（顶层会执行初始 setPair/syncUI）----
const appUrl = new URL('../room/app.js', import.meta.url);
await import(appUrl.href);

const $ = id => documentStub.getElementById(id);
const listen = $('listen');
const status = $('status');
const deviceStatus = $('device-status');
const count = $('count');

console.log('== DOM 冒烟：真实 room/app.js 处理器链路 ==');

// 开始一场 4 轮（select 的桩值默认空，显式给 4）。
$('rounds').value = '4';
$('start-form').onsubmit({ preventDefault() {} });
await tick();
check('开始后计数显示第 1/4 轮', count.textContent === '第 1 / 4 轮', count.textContent);
check('未听 X 时答案按钮禁用', $('answer-a').disabled === true && $('answer-b').disabled === true);
check('未冻结时连接按钮禁用、冻结按钮可用', $('connect').disabled === true && $('freeze').disabled === false);

// 试听 X（旧设备上下文，队列首率 48k）。
await listen.onclick({ target: { dataset: { source: 'X' } } });
await tick(); await tick();
check('试听 X 后答案按钮解锁（已实际响起）', $('answer-a').disabled === false);
check('首个音频上下文使用旧设备 48000 Hz', contexts[0]?.sampleRate === 48000, `rate=${contexts[0]?.sampleRate}`);
check('旧图源以选段起点 offset=0 启动', sources[0]?.offsetSeconds === 0, `offset=${sources[0]?.offsetSeconds}`);

// 模拟听到 0.5 s 处再冻结。
contexts[0].advance(0.5);
await $('freeze').onclick();
await tick();
check('冻结提示给出按样点计算的位置 0.485 s', deviceStatus.textContent.includes('0.485'),
  deviceStatus.textContent.slice(0, 80));
check('冻结后连接按钮可用、冻结按钮禁用', $('connect').disabled === false && $('freeze').disabled === true);
check('冻结后答案按钮重新禁用（连接未完成）', $('answer-a').disabled === true);

// 连接期间快速按 B 再按 X（两次处理器同步发起，微任务按序落状态）。
listen.onclick({ target: { dataset: { source: 'B' } } });
listen.onclick({ target: { dataset: { source: 'X' } } });
await tick(); await tick();
check('最后一次选择 X 写入状态文案', status.textContent.includes('已选择 X'), status.textContent);

// 连接未完成时点答案：必须被拦截且轮次不推进。
await listen.onclick({ target: { dataset: { guess: 'A' } } });
check('pending 期间交卷被界面守卫拦截', status.textContent.includes('不能交本轮答案'), status.textContent);
check('拦截后轮次仍为第 1/4', count.textContent === '第 1 / 4 轮', count.textContent);

// 连接：新上下文实际 16k，从锚点后第一个样点续播。
await $('connect').onclick();
await tick(); await tick();
const newSource = sources[sources.length - 1];
const expectedQ = Math.floor((23280 / 48000) * 16000) + 1; // 7761
check('新连接上下文实际采样率为 16000', contexts[1]?.sampleRate === 16000, `rate=${contexts[1]?.sampleRate}`);
check('连接成功提示包含 16000 Hz 与续播 X', deviceStatus.textContent.includes('16000') &&
  deviceStatus.textContent.includes('续播 X'), deviceStatus.textContent.slice(0, 100));
check('新图源从锚点后第一个可播样点启动（误差≤1 新间隔）',
  Math.abs(newSource.offsetSeconds - expectedQ / 16000) < 1e-9,
  `offset=${newSource.offsetSeconds} expected=${expectedQ / 16000}`);
check('重连响起 X 后答案按钮再次解锁', $('answer-a').disabled === false);
check('状态栏确认试听 X · 16000 Hz', status.textContent.includes('试听 X') && status.textContent.includes('16000'),
  status.textContent);

// 正常交完 4 轮：每轮先试听 X 再作答（猜测任意，身份由生产轮盘决定）。
let roundsSubmitted = 0;
for (let round = 1; round <= 4; round++) {
  await listen.onclick({ target: { dataset: { guess: round % 2 ? 'A' : 'B' } } });
  await tick();
  roundsSubmitted++;
  if (count.textContent.startsWith('第')) {
    await listen.onclick({ target: { dataset: { source: 'X' } } });
    await tick(); await tick();
  }
}
await tick();
const resultText = $('result').textContent;
check('四轮交卷后出现揭晓分数', /命中 \d\/4 · 随机匹配概率/.test(resultText), resultText.slice(0, 60));
const ol = $('result').children[2];
check('揭晓列表含 4 条轮次且身份只在交卷后出现', ol?.children.length === 4 &&
  /实际 [AB]/.test(resultText) && /选择 [AB]，实际 [AB]/.test(resultText),
  `${ol?.children.length} lines`);
check('揭晓后下载按钮可用、放弃按钮隐藏', $('download').hidden === false && $('reset').hidden === true);

// 放弃本场清理控制器与上下文。
await $('reset').onclick();
await tick();
check('放弃后计数回到待开始', count.textContent === '待开始', count.textContent);
check('放弃后设备状态文案清空', deviceStatus.textContent === '');
check('放弃后所有音频上下文已关闭', contexts.every(c => c.closed),
  `closed=${contexts.map(c => c.closed).join(',')}`);

console.log(`\n== DOM 冒烟：${passed} 项通过，${failures.length} 项失败 ==`);
if (failures.length) { console.error('失败：\n - ' + failures.join('\n - ')); process.exit(1); }
console.log('DOM 接线冒烟通过。');
