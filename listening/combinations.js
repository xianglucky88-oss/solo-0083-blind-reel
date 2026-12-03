export function combinations(n, k) {
  if (k < 0 || k > n) return 0;
  let out = 1;
  for (let i = 1; i <= Math.min(k, n - k); i++) out = out * (n - i + 1) / i;
  return Math.round(out);
}
