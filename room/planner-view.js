import { planSession, parseNumberList, percentText } from '../listening/planner.js';

function cell(text, className) {
  const td = document.createElement('td');
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

function renderPlan(root, report) {
  root.replaceChildren();

  const banner = document.createElement('p');
  banner.className = report.recommendation ? 'plan-banner plan-ok' : 'plan-banner plan-none';
  banner.textContent = report.message;
  root.append(banner);

  const table = document.createElement('table');
  table.className = 'plan-table';
  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const label of ['候选轮数', '连号上限', '合法轮序数', '循环答最高命中', '至少答对', '达标尾概率', '结论']) {
    const th = document.createElement('th');
    th.textContent = label;
    headRow.append(th);
  }
  head.append(headRow);
  table.append(head);

  const body = document.createElement('tbody');
  for (const row of report.rows) {
    const tr = document.createElement('tr');
    if (report.recommendation && row === report.recommendation) tr.className = 'plan-recommend';
    if (!row.legal) {
      tr.append(
        cell(String(row.count), 'num'),
        cell(String(row.maxRun), 'num'),
        cell('—'), cell('—'), cell('—'), cell('—'),
        cell(`设置无解：${row.error}`, 'plan-error')
      );
    } else {
      const meetText = row.meets
        ? `达标（至少 ${row.requiredCorrect} 轮）`
        : `不达标（最佳尾概率 ${percentText(row.bestProbability)}）`;
      tr.append(
        cell(String(row.count), 'num'),
        cell(String(row.maxRun), 'num'),
        cell(row.universe, 'num'),
        cell(`${row.maxHits}/${row.count}`, 'num'),
        cell(row.requiredCorrect === null ? '—' : `${row.requiredCorrect} 轮`, 'num plan-key'),
        cell(row.requiredProbability === null ? '—' : `${percentText(row.requiredProbability)}（${row.requiredTail.favorable}/${row.requiredTail.total}）`, 'num'),
        cell(meetText, row.meets ? 'plan-ok-text' : 'plan-error')
      );
    }
    body.append(tr);
  }
  table.append(body);
  root.append(table);

  const note = document.createElement('p');
  note.className = 'plan-note';
  note.textContent = '表中概率均为精确计数：在 A/B 各半且满足连号上限的全部合法轮序上，统计循环答案达到该成绩或更高的比例。规划只做计算，不抽签、不生成或泄露本场正式轮序。';
  root.append(note);
}

export function initPlanner() {
  const form = document.getElementById('planner-form');
  const status = document.getElementById('plan-status');
  const root = document.getElementById('plan-result');
  if (!form || !root) return;
  const run = () => {
    status.textContent = '';
    try {
      const pattern = document.getElementById('plan-pattern').value;
      const counts = parseNumberList(document.getElementById('plan-counts').value);
      const maxRuns = parseNumberList(document.getElementById('plan-caps').value);
      const target = Number(document.getElementById('plan-target').value);
      const report = planSession({ pattern, counts, maxRuns, target });
      renderPlan(root, report);
      status.textContent = report.recommendation ? '已找到最短可行场次。' : '没有可行档，请调整候选或目标。';
    } catch (error) {
      root.replaceChildren();
      status.textContent = error.message;
    }
  };
  form.addEventListener('submit', event => { event.preventDefault(); run(); });
}
