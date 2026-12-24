/**
 * API 키가 필요 없는 완전 무료 환율 조회 (Frankfurter / ECB 기준)
 * 오프라인 또는 실패 시 null을 반환해 수동 입력으로 안전하게 폴백
 */
export async function fetchFreeExchangeRateToKrw(currency: string): Promise<{ rate: number; date: string } | null> {
  const code = (currency || 'KRW').toUpperCase();
  if (code === 'KRW') return { rate: 1, date: new Date().toISOString().slice(0, 10) };

  try {
    const res = await fetch(`https://api.frankfurter.app/latest?from=${encodeURIComponent(code)}&to=KRW`);
    if (!res.ok) return null;
    const data = (await res.json()) as { date?: string; rates?: Record<string, number> };
    const rate = data.rates?.KRW;
    if (typeof rate === 'number' && rate > 0) {
      return {
        rate: Number(rate.toFixed(2)),
        date: data.date || new Date().toISOString().slice(0, 10),
      };
    }
    return null;
  } catch {
    return null;
  }
}
