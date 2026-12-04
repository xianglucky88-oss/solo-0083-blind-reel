// 交叉模式的内置立体声样音：4 秒、24 kHz、左右声道内容不同，A/B 两版在两路都有可闻差异。
// 仅用于页面无文件时试跑；正式实验请装入两份相同采样率的立体声 WAV。
const NOTES_L = [196.0, 233.08, 261.63, 293.66, 261.63, 233.08, 196.0, 174.61];
const NOTES_R = [329.63, 392.0, 440.0, 349.23, 392.0, 440.0, 523.25, 392.0];

function stereoTone(rate, duration, notes, variant, channel) {
  const length = Math.floor(rate * duration);
  return Float32Array.from({ length }, (_, index) => {
    const time = index / rate;
    const local = time % 0.5;
    const note = notes[Math.floor(time / 0.5) % notes.length];
    const envelope = Math.min(1, local / 0.025) * Math.exp(-local * 4.2);
    const phase = 2 * Math.PI * time * note;
    const brightness = channel === 'L' ? 0.18 : 0.32;
    const harmonic = variant ? brightness + 0.22 : brightness;
    const detune = variant && channel === 'R' ? 1.005 : 1;
    return 0.42 * envelope * (Math.sin(phase * detune) + harmonic * Math.sin(phase * 3));
  });
}

export function crossSample() {
  const rate = 24000;
  const duration = 4;
  return [0, 1].map(variant => ({
    rate,
    channels: [
      stereoTone(rate, duration, NOTES_L, variant, 'L'),
      stereoTone(rate, duration, NOTES_R, variant, 'R')
    ]
  }));
}
