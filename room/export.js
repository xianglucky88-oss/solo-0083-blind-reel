import { receiptCsv } from '../listening/band-receipt.js';
function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function downloadJson(doc, filename) {
  download(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }), filename);
}
export function downloadCsv(result, filename) {
  download(new Blob([receiptCsv(result)], { type: 'text/csv;charset=utf-8' }), filename);
}
