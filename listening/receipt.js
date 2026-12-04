import { grade } from './answers.js';
import { tail } from './chance.js';
export function receipt(assignments, guesses, prepared, audited = []) {
  const graded = grade(assignments, guesses), correct = graded.filter(row => row.correct).length;
  const rounds = graded.map((row, index) => ({ ...row, coverage: audited[index] }));
  return { rounds, count: rounds.length, correct, probability: tail(rounds.length, guesses.filter(x => x === 'A').length, assignments.length / 2, correct),
    match: { rate: prepared.rate, segment: prepared.segment, measured: prepared.measured, applied: prepared.applied } };
}
