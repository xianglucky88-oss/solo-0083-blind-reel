export function answer(guess) {
  if (!['A', 'B'].includes(guess)) throw Error('请选择 X 与 A 或 B 相同');
  return guess;
}
export function grade(assignments, guesses) {
  return guesses.map((guess, index) => ({ round: index + 1, guess, identity: assignments[index], correct: guess === assignments[index] }));
}
