import { scenarios } from './scenarios.js';
const requested = process.argv[2];
if (requested && !Object.hasOwn(scenarios, requested)) throw Error('未知的场景');
const result = requested
  ? await scenarios[requested]()
  : Object.fromEntries(await Promise.all(Object.entries(scenarios).map(async ([name, run]) => [name, await run()])));
console.log(JSON.stringify(result, null, 2));
