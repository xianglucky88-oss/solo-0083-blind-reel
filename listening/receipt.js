import { grade } from './answers.js';
import { tail } from './chance.js';
export function receipt(assignments, guesses, prepared) {
  const rounds = grade(assignments, guesses), correct = rounds.filter(row => row.correct).length;
  return { rounds, count: rounds.length, correct, probability: tail(rounds.length, guesses.filter(x => x === 'A').length, assignments.length / 2, correct),
    match: { rate: prepared.rate, segment: prepared.segment, measured: prepared.measured, applied: prepared.applied, calibration: prepared.calibration } };
}
