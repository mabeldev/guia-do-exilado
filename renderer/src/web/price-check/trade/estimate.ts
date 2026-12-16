export function estimatePrice(
  listings: readonly { account: string; div: number | null }[],
  total: number,
) {
  const prices: number[] = [];
  const seen = new Set();
  for (const { account, div } of listings) {
    if (div == null || !Number.isFinite(div) || div <= 0 || (account && seen.has(account)))
      continue;
    seen.add(account);
    prices.push(div);
    if (prices.length === 10) break;
  }
  if (!prices.length) return null;
  prices.sort((a, b) => a - b);
  const median = (a: number[]) =>
    (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
  // Compare price ratios so a lone very cheap or expensive listing cannot stretch the interval.
  const center = median(prices);
  const deviation = median(prices.map((p) => Math.abs(Math.log(p / center))).sort((a, b) => a - b));
  const sample =
    prices.length < 5
      ? prices
      : prices.filter(
          (p) => Math.abs(Math.log(p / center)) <= Math.max(Math.log(2), 3 * deviation),
        );
  const n = sample.length,
    low = sample[0],
    high = sample[n - 1];
  const level =
    n >= 8 && total >= 20 && high <= low * 2 ? 'high' : n >= 4 && high <= low * 4 ? 'mid' : 'low';
  return { low, high, mid: median(sample), n, level };
}
