import { runCompactCheck } from './compact-check.js';

try {
  const report = await runCompactCheck();
  console.log(report.lines.join('\n'));
  console.log(`\n[compact-check] ${report.checks} 项断言全部通过`);
  process.exit(0);
} catch (error) {
  console.error(`\n[compact-check] 核对未通过：${error.message}`);
  console.error(error.stack);
  process.exit(1);
}
