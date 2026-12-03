export const scale = (tracks, gain) => tracks.map(track => track.map(value => value * gain));
