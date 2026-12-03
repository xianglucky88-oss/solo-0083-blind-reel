export function removeOffset(tracks) {
  return tracks.map(track => {
    const average = track.reduce((sum, sample) => sum + sample, 0) / track.length;
    return track.map(sample => sample - average);
  });
}
