import { common } from '../listening/compatibility.js';

export function showPair(pair, label, fields) {
  const metadata = common(...pair);
  fields.label.textContent = `${label} · ${metadata.rate} Hz · ${metadata.channels} 声道`;
  if (fields.start) fields.start.value = '0';
  if (fields.end) fields.end.value = String(metadata.length / metadata.rate);
  return metadata;
}
