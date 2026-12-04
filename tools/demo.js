import { scenarios } from './scenarios.js';
const requested = process.argv[2];
if (requested && !Object.hasOwn(scenarios, requested)) throw Error('未知的场景');
const run = requested ? scenarios[requested] : async () => Object.fromEntries(
  await Promise.all(Object.entries(scenarios).map(async ([name, run]) => [name, await run()]))
);
const result = await run();
console.log(JSON.stringify(result, null, 2));
