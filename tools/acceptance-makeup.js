import { runMakeupAcceptance } from './makeup-check.js';

const report = await runMakeupAcceptance();
console.log(JSON.stringify(report, null, 2));
if (!report.ok) {
  console.error('\n盲补听验收未通过：');
  for (const check of report.checks.filter(c => !c.ok)) console.error(`  ✗ ${check.label}${check.detail ? ' :: ' + JSON.stringify(check.detail) : ''}`);
  if (report.fatal) console.error(`  致命错误：${report.fatal.message}`);
  process.exit(1);
}
console.error('\n盲补听验收全部通过：四轮 A,A,B,B；第2轮搁置书签 P=12000，迟来 X 在第4轮返回被隔离；补听 X 从 P 接上；第2轮弃答；三次命中，概率 1/6。');
