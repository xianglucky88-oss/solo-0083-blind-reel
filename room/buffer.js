export function audioBuffer(context, tracks, rate) {
  const buffer = context.createBuffer(tracks.length, tracks[0].length, rate);
  tracks.forEach((track, channel) => buffer.copyToChannel(track, channel));
  return buffer;
}
