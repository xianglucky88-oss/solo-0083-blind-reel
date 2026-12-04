#!/usr/bin/env node
// 用交叉实验下载的结果 JSON 复算三个命中率差与交互差的精确随机概率。
// 用法：node tools/cross-recompute.js <cross-ear-channel-result.json>
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { recomputeCross } from '../listening/cross-score.js';

const file = process.argv[2];
if (!file) {
  console.error('用法: node tools/cross-recompute.js <交叉结果 JSON 路径>');
  process.exit(2);
}

const doc = JSON.parse(await readFile(resolve(file), 'utf8'));
const fresh = recomputeCross(doc);

const summary = {
  file: resolve(file),
  rounds: doc.rounds?.length,
  hits: fresh.hits,
  rate: Object.fromEntries(Object.entries(fresh.rate).map(([id, value]) => [id, Number(value.toFixed(6))])),
  differences: {
    dOriginal_pp: Number((fresh.differences.dOriginal * 100).toFixed(4)),
    dEar_pp: Number((fresh.differences.dEar * 100).toFixed(4)),
    dInteraction_pp: Number((fresh.differences.dInteraction * 100).toFixed(4))
  },
  exactRandomTests: fresh.random.tests,
  domain: fresh.random.domain
};

let consistency = null;
if (doc.analysis) {
  const oldTest = doc.analysis.random?.tests?.interaction;
  const newTest = fresh.random.tests.interaction;
  consistency = {
    interactionProbabilityMatchesReceipt: Boolean(oldTest && oldTest.extreme === newTest.extreme && oldTest.domainSize === newTest.domainSize),
    receiptInteraction: oldTest ? { extreme: oldTest.extreme, domainSize: oldTest.domainSize, probability: oldTest.probability } : null,
    recomputedInteraction: { extreme: newTest.extreme, domainSize: newTest.domainSize, probability: newTest.probability }
  };
}

console.log(JSON.stringify({ ...summary, consistency }, null, 2));
