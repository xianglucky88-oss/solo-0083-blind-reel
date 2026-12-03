import { combinations } from './combinations.js';
export function tail(N, positiveGuesses, positiveAssignments, score) {
  let favorable = 0;
  for (let hits = 0; hits <= positiveAssignments; hits++) {
    const correct = N - positiveGuesses - positiveAssignments + 2 * hits;
    if (correct >= score) favorable += combinations(positiveGuesses, hits) * combinations(N - positiveGuesses, positiveAssignments - hits);
  }
  return favorable / combinations(N, positiveAssignments);
}
