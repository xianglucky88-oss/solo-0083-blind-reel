import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transport } from '../room/transport.js';

// 轻量 WebAudio 桩：只实现 transport 用到的接口，使真实播放器模块
// 可以在 Node 下验证游标单位、同位接续与取消代际守卫。
class MockBuffer {
  constructor(channels, length, rate) {
    this.numberOfChannels = channels;
    this.length = length;
    this.sampleRate = rate;
    this.channels = Array.from({ length: channels }, () => new Float32Array(length));
  }
  copyToChannel(data, channel) { this.channels[channel] = data; }
}
class MockSource {
  constructor(context) { this.context = context; this.onended = null; this.startedAt = null; this.stopped = false; this.disconnected = false; }
  connect() {}
  start(when, offset) { this.startedAt = { when, offset }; this.context.sources.push(this); }
  stop() { this.stopped = true; }
  disconnect() { this.disconnected = true; }
}
class MockAudioContext {
  static instances = [];
  constructor() {
    this.state = 'suspended';
    this.currentTime = 0;
    this.destination = {};
    this.sources = [];
    MockAudioContext.instances.push(this);
  }
  async resume() { this.state = 'running'; }
  createBuffer(channels, length, rate) { return new MockBuffer(channels, length, rate); }
  createBufferSource() { return new MockSource(this); }
}
globalThis.AudioContext = MockAudioContext;

const track = new Float32Array(24000); // 24 kHz 下 1 秒选段

test('普通 play 接口从选段起点（秒偏移 0）启动并返回 true', async () => {
  const player = transport();
  const ok = await player.play([track], 24000);
  assert.equal(ok, true);
  const ctx = MockAudioContext.instances.at(-1);
  assert.deepEqual(ctx.sources.at(-1).startedAt, { when: 0, offset: 0 });
});

test('request 的样点偏移换算为 WebAudio 秒偏移', async () => {
  const player = transport();
  const handle = player.request({ tracks: [track], rate: 24000, offset: 12000 });
  await handle.started;
  const ctx = MockAudioContext.instances.at(-1);
  assert.equal(ctx.sources.at(-1).startedAt.offset, 0.5);
  await handle.ready;
});

test('启动在输出前被取消：不创建音源，ready 以 AbortError 拒绝', async () => {
  const player = transport();
  const handle = player.request({ tracks: [track], rate: 24000 });
  handle.cancel();
  await assert.rejects(handle.ready, error => error.name === 'AbortError');
  const ctx = MockAudioContext.instances.at(-1);
  assert.equal(ctx.sources.length, 0);
});

test('A/B/X 切换按实际时钟位置同位接续，停止后游标归零', async () => {
  const player = transport();
  const a = player.request({ tracks: [track], rate: 24000 });
  await a.ready;
  const ctx = MockAudioContext.instances.at(-1);
  ctx.currentTime = 0.5; // A 已实际播出 0.5 秒 = 12000 样点

  const b = player.request({ tracks: [track], rate: 24000 }); // 不传 offset => 跟随提交游标
  await b.started;
  assert.equal(ctx.sources.at(-1).startedAt.offset, 0.5, 'B 从 A 实际播到的 0.5s 接上');
  await b.ready;

  player.stop(true);
  const c = player.request({ tracks: [track], rate: 24000 });
  await c.started;
  assert.equal(ctx.sources.at(-1).startedAt.offset, 0, '停止并重置后回到选段起点');
  await c.ready;
});
