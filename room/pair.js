import { wave } from '../listening/wave.js';
export async function loadPair(a, b) {
  if (!a || !b) throw Error('请同时选定 A 和 B');
  if ([a, b].some(file => file.size > 6 * 1024 * 1024)) throw Error('单条素材不得超过 6 MiB');
  return Promise.all([a, b].map(async file => wave(await file.arrayBuffer())));
}
