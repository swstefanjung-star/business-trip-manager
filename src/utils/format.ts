export function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function formatKrw(amount: number): string {
  const rounded = Math.round(amount || 0);
  return `${rounded.toLocaleString('ko-KR')}원`;
}

export function formatCurrency(amount: number, currency: string): string {
  const val = Number.isFinite(amount) ? amount : 0;
  if (currency === 'KRW') return formatKrw(val);
  if (currency === 'JPY') return `¥${Math.round(val).toLocaleString('ko-KR')}`;
  if (currency === 'USD') return `$${val.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  if (currency === 'EUR') return `€${val.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  return `${val.toLocaleString('ko-KR', { maximumFractionDigits: 2 })} ${currency}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function calcTripDaysNights(startDate: string, endDate: string): { days: number; nights: number } {
  if (!startDate || !endDate) return { days: 1, nights: 0 };
  const s = new Date(`${startDate}T00:00:00`);
  const e = new Date(`${endDate}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) {
    return { days: 1, nights: 0 };
  }
  const diffDays = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24));
  return { days: diffDays + 1, nights: diffDays };
}

export function listTripDates(startDate: string, endDate: string): string[] {
  const { days } = calcTripDaysNights(startDate, endDate);
  const result: string[] = [];
  const base = new Date(`${startDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return [];
  for (let i = 0; i < Math.min(days, 60); i++) {
    const d = new Date(base.getTime() + i * 86400000);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    result.push(`${yyyy}-${mm}-${dd}`);
  }
  return result;
}

export function getDDayLabel(startDate: string, endDate: string): string {
  if (!startDate) return '';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const s = new Date(`${startDate}T00:00:00`);
  const e = new Date(`${endDate || startDate}T00:00:00`);
  if (today < s) {
    const diff = Math.ceil((s.getTime() - today.getTime()) / 86400000);
    return `D-${diff}`;
  }
  if (today <= e) {
    const dayNum = Math.floor((today.getTime() - s.getTime()) / 86400000) + 1;
    return `출장 ${dayNum}일차`;
  }
  const after = Math.floor((today.getTime() - e.getTime()) / 86400000);
  return `종료 +${after}일`;
}

export function checkPassportExpiryWarning(expiryDate: string, tripStartDate: string): {
  level: 'ok' | 'warning' | 'expired';
  monthsRemaining: number;
  message: string;
} {
  if (!expiryDate) {
    return { level: 'warning', monthsRemaining: 0, message: '여권 만료일이 입력되지 않았습니다.' };
  }
  const ref = tripStartDate ? new Date(`${tripStartDate}T00:00:00`) : new Date();
  const exp = new Date(`${expiryDate}T00:00:00`);
  if (Number.isNaN(exp.getTime())) {
    return { level: 'warning', monthsRemaining: 0, message: '여권 만료일 형식을 확인해 주세요.' };
  }
  const diffDays = Math.floor((exp.getTime() - ref.getTime()) / 86400000);
  const months = Number((diffDays / 30.4375).toFixed(1));
  if (diffDays <= 0) {
    return { level: 'expired', monthsRemaining: months, message: '출발일 기준 여권이 만료되었습니다!' };
  }
  if (diffDays < 183) {
    return {
      level: 'warning',
      monthsRemaining: months,
      message: `출발일 기준 잔여 유효기간이 약 ${months}개월(6개월 미만)입니다. 재발급을 확인하세요.`,
    };
  }
  return { level: 'ok', monthsRemaining: months, message: `출발일 기준 잔여 유효기간 약 ${months}개월 (정상)` };
}

export function maskSecret(value: string, visibleEnd = 3): string {
  if (!value) return '';
  if (value.length <= visibleEnd) return '*'.repeat(value.length);
  return `${value.slice(0, 2)}${'*'.repeat(Math.max(2, value.length - visibleEnd - 2))}${value.slice(-visibleEnd)}`;
}

export function maskPhone(phone: string): string {
  if (!phone) return '';
  return phone.replace(/(\d{2,3})-?(\d{3,4})-?(\d{4})/, '$1-****-$3');
}

export function formatDurationSec(sec?: number): string {
  if (!sec || sec <= 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array | string): Promise<string> {
  const bytes =
    typeof data === 'string'
      ? new TextEncoder().encode(data)
      : data instanceof Uint8Array
        ? data
        : new Uint8Array(data);
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
