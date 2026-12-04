// 内置“已知容易分辨”的校验对照片段：一条平稳低沉长音，一条明亮快速高音琶音。
// 与正式样音同样为 24 kHz 单声道、4 秒，便于无需导入文件即可走通校验流程。
function controlTone(rate, kind) {
  const n = rate * 4;
  return Float32Array.from({ length: n }, (_, i) => {
    const time = i / rate;
    if (kind === 0) {
      const attack = Math.min(1, time / 0.02);
      const release = Math.min(1, (4 - time) / 0.05);
      const envelope = attack * release;
      const phase = 2 * Math.PI * 196 * time;
      return 0.5 * envelope * (Math.sin(phase) + 0.12 * Math.sin(phase * 2));
    }
    const step = 0.25;
    const local = time % step;
    const note = [880, 1108.73, 1318.51, 1760][Math.floor(time / step) % 4];
    const envelope = Math.min(1, local / 0.008) * Math.exp(-local * 7);
    const phase = 2 * Math.PI * note * time;
    return 0.55 * envelope * (Math.sin(phase) + 0.4 * Math.sin(phase * 2));
  });
}

export function controlSample() {
  const rate = 24000;
  return [0, 1].map(kind => ({ rate, channels: [controlTone(rate, kind)] }));
}
