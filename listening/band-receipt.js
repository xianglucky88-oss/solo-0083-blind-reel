// 揭晓与下载素材：把频带定义、每轮真正播放的 X 身份、作答与判定结果
// 组装成可核对的收据，并提供逐行 CSV，保证“原频带”与“真正试听的那组轮次”对得上。
function csvCell(value) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function bandReceiptRows(result) {
  const rows = [];
  for (const bandResult of result.bands) {
    const band = result.frequencyBands[bandResult.band];
    for (const round of bandResult.rounds) {
      rows.push({
        band: bandResult.band,
        bandStartBin: band.start,
        bandStopBin: band.stop,
        round: round.round,
        xIdentity: round.identity,
        guess: round.guess,
        correct: round.correct,
        bandCorrect: bandResult.correct,
        bandProbability: bandResult.probability,
        critical: bandResult.critical,
        passed: bandResult.passed
      });
    }
  }
  return rows;
}

export function receiptCsv(result) {
  const rows = bandReceiptRows(result);
  const header = Object.keys(rows[0]);
  const lines = [header.join(',')];
  for (const row of rows) lines.push(header.map(key => csvCell(row[key])).join(','));
  return lines.join('\n') + '\n';
}
