import React, { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  HardDrive,
  Mail,
  MapPin,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import {
  REGION_GRADE_LABELS,
  RegionGrade,
  StorageUsageStats,
  TRIP_STATUS_LABELS,
  TripBundle,
  TripStatus,
} from '../../types/trip';
import { calcTripDaysNights, formatBytes, formatKrw, getDDayLabel } from '../../utils/format';
import { evaluateTripCompleteness } from '../../utils/tripCompleteness';
import { CountryFlag } from '../common/CountryFlag';

interface Props {
  bundles: TripBundle[];
  selectedTripId: string | null;
  usage: StorageUsageStats;
  signedInEmail?: string;
  onGoLogin?: () => void;
  onSelectTrip: (tripId: string) => void;
  onCreateTrip: (payload: {
    title: string;
    purpose: string;
    destinationCountry: string;
    destinationCity: string;
    regionGrade: RegionGrade;
    organization: string;
    startDate: string;
    endDate: string;
    defaultCurrency: string;
    defaultExchangeRate: number;
  }) => Promise<void>;
  onDeleteTrip: (tripId: string) => Promise<void>;
  onOpenQuickIntake: () => void;
}

const STATUS_BADGE: Record<TripStatus, string> = {
  preparing: 'bg-sky-100 text-sky-800',
  in_progress: 'bg-indigo-100 text-indigo-800',
  settling: 'bg-amber-100 text-amber-800',
  waiting_payment: 'bg-orange-100 text-orange-800',
  paid_ready_archive: 'bg-emerald-100 text-emerald-800',
  archived: 'bg-slate-200 text-slate-700',
};

export const TripSidebarList: React.FC<Props> = ({
  bundles,
  selectedTripId,
  usage,
  signedInEmail,
  onGoLogin,
  onSelectTrip,
  onCreateTrip,
  onDeleteTrip,
  onOpenQuickIntake,
}) => {
  const [filter, setFilter] = useState<'all' | 'active' | 'settling' | 'ready'>('all');
  const [showNew, setShowNew] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    title: '',
    purpose: '',
    destinationCountry: '대한민국',
    destinationCity: '부산',
    regionGrade: 'domestic' as RegionGrade,
    organization: '',
    startDate: today,
    endDate: today,
    defaultCurrency: 'KRW',
    defaultExchangeRate: 1,
  });

  const filtered = bundles.filter((b) => {
    const st = b.trip.status;
    if (filter === 'active') return st === 'preparing' || st === 'in_progress';
    if (filter === 'settling') return st === 'settling' || st === 'waiting_payment';
    if (filter === 'ready') return st === 'paid_ready_archive' || st === 'archived';
    return true;
  });

  const storagePercent = Math.min(100, (usage.storageBytes / usage.storageLimitBytes) * 100);
  const dbPercent = Math.min(100, (usage.dbBytes / usage.dbLimitBytes) * 100);

  const handleSubmitNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    await onCreateTrip(form);
    setShowNew(false);
    setForm({
      title: '',
      purpose: '',
      destinationCountry: '대한민국',
      destinationCity: '',
      regionGrade: 'domestic',
      organization: '',
      startDate: today,
      endDate: today,
      defaultCurrency: 'KRW',
      defaultExchangeRate: 1,
    });
  };

  return (
    <aside className="w-full lg:w-[320px] xl:w-[340px] shrink-0 flex flex-col gap-3 no-print">
      {/* 미로그인 시 원탭 간편 로그인 유도 (모바일·PC 공용) */}
      {!signedInEmail && onGoLogin && (
        <button
          type="button"
          onClick={onGoLogin}
          className="w-full text-left bg-gradient-to-r from-blue-700 to-indigo-700 text-white rounded-xl p-3.5 shadow-sm flex items-center justify-between gap-2 active:scale-[0.99] transition"
        >
          <div className="min-w-0">
            <div className="text-xs font-extrabold">클라우드 자동 동기화 로그인</div>
            <div className="text-[11px] text-blue-100 mt-0.5 truncate">
              Google · Gmail 1클릭 로그인 (1회 후 자동 유지)
            </div>
          </div>
          <span className="shrink-0 px-2.5 py-1 rounded-lg bg-white text-blue-800 text-[11px] font-extrabold">
            로그인 →
          </span>
        </button>
      )}

      {/* 상단 액션 헤더 */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 sm:p-3.5 space-y-2.5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-slate-900">출장 목록 ({bundles.length})</h2>
          <div className="flex items-center gap-1.5">
            <button
              onClick={onOpenQuickIntake}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 active:scale-[0.98]"
              title="Gmail 접수 메일로 출장 임의생성 또는 기존 출장에 반영"
            >
              <Mail className="w-3 h-3" /> Gmail접수
            </button>
            <button
              onClick={() => setShowNew(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-blue-700 text-white hover:bg-blue-800 active:scale-[0.98]"
            >
              <Plus className="w-3 h-3" /> 새출장
            </button>
          </div>
        </div>

        {/* 필터 */}
        <div className="grid grid-cols-4 gap-1 text-[11px]">
          {[
            { id: 'all', label: '전체' },
            { id: 'active', label: '진행중' },
            { id: 'settling', label: '정산중' },
            { id: 'ready', label: '이관/완료' },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id as typeof filter)}
              className={`py-1.5 sm:py-1 rounded-md font-semibold transition ${
                filter === f.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* 무료 용량 미니 게이지 (모바일에서는 70% 이상 경고 시에만 표시해 화면 공간 절약) */}
        <div
          className={`pt-2 border-t border-slate-100 text-[11px] space-y-1 ${
            storagePercent >= 70 || dbPercent >= 70 ? 'block' : 'hidden sm:block'
          }`}
        >
          <div className="flex items-center justify-between text-slate-500">
            <span className="inline-flex items-center gap-1 font-medium">
              <HardDrive className="w-3 h-3 text-blue-600" /> 무료 용량 (0원)
            </span>
            <span>
              {formatBytes(usage.storageBytes)} / 1GB
            </span>
          </div>
          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${
                storagePercent >= 85 || dbPercent >= 85 ? 'bg-red-500' : storagePercent >= 70 ? 'bg-amber-500' : 'bg-emerald-600'
              }`}
              style={{ width: `${Math.max(2, storagePercent)}%` }}
            />
          </div>
          {(storagePercent >= 70 || dbPercent >= 70) && (
            <div className="flex items-center gap-1 text-amber-700 font-medium">
              <AlertTriangle className="w-3 h-3 shrink-0" /> 지급완료 출장을 PC로 이관해 주세요
            </div>
          )}
        </div>
      </div>

      {/* 좌측 출장별 카드 리스트 */}
      <div className="space-y-2.5 lg:max-h-[calc(100vh-230px)] lg:overflow-y-auto pr-0.5">
        {filtered.length === 0 ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
            등록된 출장이 없습니다.
            <br />
            상단 [새출장] 또는 [Gmail접수]로 추가하세요.
          </div>
        ) : (
          filtered.map((b) => {
            const active = selectedTripId === b.trip.id;
            const { days, nights } = calcTripDaysNights(b.trip.startDate, b.trip.endDate);
            const totalKrw =
              b.expenses
                .filter((e) => e.settlementType !== 'company_direct')
                .reduce((s, e) => s + e.amountKrw, 0) +
              b.allowances.reduce((s, a) => s + a.totalKrw, 0);
            const leader = b.members.find((m) => m.role === 'leader') || b.members[0];
            const comp = evaluateTripCompleteness(b);

            return (
              <div
                key={b.trip.id}
                onClick={() => onSelectTrip(b.trip.id)}
                className={`rounded-xl border p-3.5 cursor-pointer transition active:scale-[0.99] space-y-2 ${
                  active
                    ? 'bg-blue-50/70 border-blue-600 ring-2 ring-blue-100 shadow-sm'
                    : 'bg-white border-slate-200 hover:border-blue-300 hover:shadow-xs'
                }`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <CountryFlag country={b.trip.destinationCountry} city={b.trip.destinationCity} size="sm" />
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${STATUS_BADGE[b.trip.status]}`}>
                      {TRIP_STATUS_LABELS[b.trip.status]}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                      {getDDayLabel(b.trip.startDate, b.trip.endDate)}
                    </span>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (window.confirm(`"${b.trip.title}" 출장을 삭제할까요?`)) {
                        void onDeleteTrip(b.trip.id);
                      }
                    }}
                    className="p-1 text-slate-400 hover:text-red-600 rounded"
                    title="출장 삭제"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <h3 className={`text-sm font-bold leading-snug ${active ? 'text-blue-950' : 'text-slate-900'}`}>
                  {b.trip.title}
                </h3>

                <div className="space-y-1 text-[11px] text-slate-600">
                  <div className="flex items-center gap-1.5">
                    <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">
                      {b.trip.destinationCountry} {b.trip.destinationCity}
                      {b.trip.organization ? ` · ${b.trip.organization}` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                    <span>
                      {b.trip.startDate} ~ {b.trip.endDate} ({nights}박 {days}일)
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                    <span className="inline-flex items-center gap-1">
                      <Users className="w-3 h-3 text-slate-400" />
                      {b.members.length === 0
                        ? '인원 미등록'
                        : b.members.length === 1
                          ? `${leader?.nameKr}`
                          : `${leader?.nameKr} 외 ${b.members.length - 1}명`}
                    </span>
                    <span className="font-bold text-slate-800">{formatKrw(totalKrw)}</span>
                  </div>
                  {/* 부족한 정보 / 등록 완성도 바 */}
                  <div className="pt-1">
                    <div className="flex items-center justify-between text-[10px] mb-0.5">
                      <span className={comp.missing.length === 0 ? 'text-emerald-700 font-bold' : 'text-amber-700 font-semibold'}>
                        {comp.missing.length === 0
                          ? '필수 정보 등록 완료'
                          : `미입력 ${comp.missing.length}건: ${comp.missing
                              .slice(0, 2)
                              .map((m) => m.label.split(' ')[0])
                              .join(', ')}${comp.missing.length > 2 ? ' 외' : ''}`}
                      </span>
                      <span className="text-slate-400 font-semibold">{comp.percent}%</span>
                    </div>
                    <div className="h-1 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${comp.missing.length === 0 ? 'bg-emerald-500' : 'bg-amber-500'}`}
                        style={{ width: `${Math.max(8, comp.percent)}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 새 출장 등록 모달 */}
      {showNew && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={handleSubmitNew}
            className="bg-white rounded-2xl shadow-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <h2 className="text-lg font-bold text-slate-900">새 출장 등록</h2>
            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">출장명 *</label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="예: 오사카 고객사 정기 점검 출장"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">출장 목적</label>
                <textarea
                  rows={2}
                  value={form.purpose}
                  onChange={(e) => setForm({ ...form, purpose: e.target.value })}
                  placeholder="주요 방문 목적과 목표를 입력하세요"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">방문 국가</label>
                  <input
                    value={form.destinationCountry}
                    onChange={(e) => setForm({ ...form, destinationCountry: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">방문 도시</label>
                  <input
                    value={form.destinationCity}
                    onChange={(e) => setForm({ ...form, destinationCity: e.target.value })}
                    placeholder="예: 도쿄 / 부산"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">지역 등급 (제수당 기준)</label>
                  <select
                    value={form.regionGrade}
                    onChange={(e) => {
                      const rg = e.target.value as RegionGrade;
                      setForm({
                        ...form,
                        regionGrade: rg,
                        defaultCurrency: rg === 'domestic' ? 'KRW' : 'USD',
                        defaultExchangeRate: rg === 'domestic' ? 1 : 1380,
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {(Object.keys(REGION_GRADE_LABELS) as RegionGrade[]).map((k) => (
                      <option key={k} value={k}>
                        {REGION_GRADE_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">방문 기관 / 거래처</label>
                  <input
                    value={form.organization}
                    onChange={(e) => setForm({ ...form, organization: e.target.value })}
                    placeholder="예: A사 본사"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">출발일 *</label>
                  <input
                    type="date"
                    required
                    value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">귀국일 *</label>
                  <input
                    type="date"
                    required
                    value={form.endDate}
                    onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">기본 통화</label>
                  <select
                    value={form.defaultCurrency}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        defaultCurrency: e.target.value,
                        defaultExchangeRate: e.target.value === 'KRW' ? 1 : e.target.value === 'JPY' ? 9.5 : 1380,
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="KRW">KRW (원)</option>
                    <option value="USD">USD (달러)</option>
                    <option value="JPY">JPY (엔)</option>
                    <option value="EUR">EUR (유로)</option>
                    <option value="CNY">CNY (위안)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">출장 기준 환율 (KRW)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.defaultExchangeRate}
                    onChange={(e) => setForm({ ...form, defaultExchangeRate: Number(e.target.value) || 1 })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNew(false)}
                className="px-4 py-2 text-sm rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                취소
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                출장 생성
              </button>
            </div>
          </form>
        </div>
      )}
    </aside>
  );
};
