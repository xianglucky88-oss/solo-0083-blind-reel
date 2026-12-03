export const clip = (a, { start, end }) => a.channels.map(track => track.slice(start, end));
