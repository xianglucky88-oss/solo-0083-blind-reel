/** 揭晓页面与结果下载共用的成绩/规则文案，保证两处一致。 */

export function formatPercent(probability) {
  const p = Number(probability);
  if (!Number.isFinite(p)) return '—';
  if (p === 0) return '0%';
  const scaled = p * 100;
  return scaled >= 0.01 ? `${scaled.toFixed(2)}%` : `${scaled.toExponential(2)}%`;
}

export function headline(doc) {
  return `命中 ${doc.correct}/${doc.count} · 随机匹配概率 ${formatPercent(doc.probability)}`;
}

export function fractionLine(doc) {
  if (!doc.tail) return '';
  return `达到本次命中数或更高：${doc.tail.favorable}/${doc.tail.total} 条合法轮序`;
}

export function ruleLine(doc) {
  const rule = doc.rule ?? {};
  if (doc.mode === 'run-cap' || rule.mode === 'run-cap') {
    return `本场规则：${rule.count} 轮，A、B 各 ${rule.halves} 轮，任意同侧连号不超过 ${rule.maxRun} 轮；从全部 ${rule.universe} 条满足条件的完整轮序中公平抽取，每条机会相同。`;
  }
  return `本场规则（旧平衡模式）：${rule.count ?? doc.count} 轮，A、B 各 ${rule.halves ?? (doc.count / 2)} 轮，不限制连号；在全部 ${rule.universe ?? '—'} 种平衡分配中公平抽取。`;
}

export function methodLine(doc) {
  if (doc.mode === 'run-cap' || doc.rule?.mode === 'run-cap') {
    return '概率按受试者本场逐轮实际答案，在“A/B 各半且满足连号上限”的全部合法轮序中，精确统计命中数达到本次成绩或更高的比例；全程计数，不抽样。';
  }
  return '概率按给定答案序列，在全部平衡分配（A/B 各半）中计算达到此分数或更高的比例；同一按键反复猜也不能通过概率分析制造优势。';
}

export function roundLines(doc) {
  return doc.rounds.map(row => `第 ${row.round} 轮：选择 ${row.guess}，实际 ${row.identity} · ${row.correct ? '命中' : '未命中'}`);
}

/** 下载的 JSON 收据中附带的纯文本报告，内容与揭晓页面同源。 */
export function reportText(doc) {
  return [headline(doc), fractionLine(doc), ruleLine(doc), methodLine(doc), ...roundLines(doc)].filter(Boolean).join('\n');
}
