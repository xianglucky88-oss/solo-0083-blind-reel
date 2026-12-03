export function measure(tracks) {
  let squared = 0, peak = 0, count = 0;
  for (const track of tracks) for (const x of track) {
    squared += x * x; count++; peak = Math.max(peak, Math.abs(x));
  }
  return { rms: Math.sqrt(squared / count), peak };
}
