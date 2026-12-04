import { reportText } from './report.js';

export function exportReceipt(doc) {
  const receipt = { ...doc, report: reportText(doc) };
  const url = URL.createObjectURL(new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'blind-reel-result.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
