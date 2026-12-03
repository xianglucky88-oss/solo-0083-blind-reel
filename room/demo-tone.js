const notes = [220, 277.18, 329.63, 246.94, 293.66, 369.99, 329.63, 277.18];
export function demoTone(rate, variant) {
  const n = rate * 4;
  return Float32Array.from({ length: n }, (_, i) => {
    const time = i / rate;
    const local = time % 0.5;
    const note = notes[Math.floor(time / 0.5)];
    const envelope = Math.min(1, local / .025) * Math.exp(-local * 5);
    const phase = 2 * Math.PI * time * note;
    return (variant ? 0.34 : 0.56) * envelope * (Math.sin(phase) + (variant ? 0.5 : 0.15) * Math.sin(phase * 3));
  });
}
