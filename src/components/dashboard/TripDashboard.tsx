import React, { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Calendar,
  CheckCircle2,
  CreditCard,
  HardDrive,
  MapPin,
  Plus,
  RefreshCw,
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

interface Props {
  bundles: TripBundle[];
  usage: StorageUsageStats;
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
  onLoadDemo: () => Promise<void>;
  onOpenArchiveVault: () => void;
}

const STATUS_BADGE: Record<TripStatus, string> = {
  preparing: 'bg-sky-100 text-sky-800',
  in_progress: 'bg-indigo-100 text-indigo-800',
  settling: 'bg-amber-100 text-amber-800',
  waiting_payment: 'bg-orange-100 text-orange-800',
  paid_ready_archive: 'bg-emerald-100 text-emerald-800',
  archived: 'bg-slate-200 text-slate-700',
};

export const TripDashboard: React.FC<Props> = ({
  bundles,
  usage,
  onSelectTrip,
  onCreateTrip,
  onDeleteTrip,
  onLoadDemo,
  onOpenArchiveVault,
}) => {
  const [filter, setFilter] = useState<'all' | 'active' | 'settling' | 'ready_archive'>('all');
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

  const dbPercent = Math.min(100, (usage.dbBytes / usage.dbLimitBytes) * 100);
  const storagePercent = Math.min(100, (usage.storageBytes / usage.storageLimitBytes) * 100);
  const warnStorage = dbPercent >= 70 || storagePercent >= 70;

  const filtered = bundles.filter((b) => {
    const st = b.trip.status;
    if (filter === 'active') return st === 'preparing' || st === 'in_progress';
    if (filter === 'settling') return st === 'settling' || st === 'waiting_payment';
    if (filter === 'ready_archive') return st === 'paid_ready_archive' || st === 'archived';
    return true;
  });

  const readyArchiveCount = bundles.filter((b) => b.trip.status === 'paid_ready_archive').length;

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
    <div className="space-y-6">
      {/* 상단 헤더 & 용량 게이지 */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">출장 대시보드</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            출장 전(인원·문서) → 출장 중(일정·회의록·영수증) → 출장 후(법인/개인/제수당 정산·보고) → 지급완료 후 PC 이관
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onLoadDemo}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            샘플 출장 추가
          </button>
          <button
            onClick={() => setShowNew(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            새 출장 등록
          </button>
        </div>
      </div>

      {/* 무료 클라우드 용량 모니터링 카드 */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-blue-700" />
            <span className="text-sm font-semibold text-slate-800">무료 클라우드 용량 현황 (Supabase Free 한도 기준)</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-medium">
              카드 등록 불필요 · 0원
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>출장 {usage.tripCount}건 · 첨부파일 {usage.fileCount}개</span>
            {readyArchiveCount > 0 && (
              <button
                onClick={onOpenArchiveVault}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 font-semibold hover:bg-emerald-100"
              >
                <Archive className="w-3.5 h-3.5" />
                이관 가능 {readyArchiveCount}건
              </button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className="flex justify-between text-xs text-slate-600 mb-1">
              <span>DB 데이터 (한도 500 MB)</span>
              <span className="font-medium">
                {formatBytes(usage.dbBytes)} ({dbPercent.toFixed(2)}%)
              </span>
            </div>
            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${dbPercent >= 85 ? 'bg-red-500' : dbPercent >= 70 ? 'bg-amber-500' : 'bg-blue-600'}`}
                style={{ width: `${Math.max(1, dbPercent)}%` }}
              />
            </div>
          </div>
          <div>
            <div className="flex justify-between text-xs text-slate-600 mb-1">
              <span>첨부파일 Storage (한도 1 GB · 자동 압축 적용)</span>
              <span className="font-medium">
                {formatBytes(usage.storageBytes)} ({storagePercent.toFixed(2)}%)
              </span>
            </div>
            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${storagePercent >= 85 ? 'bg-red-500' : storagePercent >= 70 ? 'bg-amber-500' : 'bg-emerald-600'}`}
                style={{ width: `${Math.max(1, storagePercent)}%` }}
              />
            </div>
          </div>
        </div>
        {warnStorage && (
          <div className="mt-3 flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>무료 용량의 70% 이상을 사용 중입니다. 지급 완료된 출장을 [PC 백업/정리] 탭에서 이관 후 클라우드에서 삭제해 공간을 확보하세요.</span>
          </div>
        )}
      </div>

      {/* 필터 바 */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'all', label: `전체 (${bundles.length})` },
          {
            id: 'active',
            label: `준비·진행중 (${bundles.filter((b) => b.trip.status === 'preparing' || b.trip.status === 'in_progress').length})`,
          },
          {
            id: 'settling',
            label: `정산·지급대기 (${bundles.filter((b) => b.trip.status === 'settling' || b.trip.status === 'waiting_payment').length})`,
          },
          {
            id: 'ready_archive',
            label: `지급완료·이관 (${bundles.filter((b) => b.trip.status === 'paid_ready_archive' || b.trip.status === 'archived').length})`,
          },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setFilter(t.id as typeof filter)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              filter === t.id
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 출장 카드 목록 */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-slate-300 p-12 text-center">
          <p className="text-slate-600 font-medium">해당 조건의 출장이 없습니다.</p>
          <p className="text-xs text-slate-400 mt-1">우측 상단 [새 출장 등록] 또는 [샘플 출장 추가]로 시작해 보세요.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((b) => {
            const { days, nights } = calcTripDaysNights(b.trip.startDate, b.trip.endDate);
            const corpSum = b.expenses
              .filter((e) => e.settlementType === 'corporate_card')
              .reduce((s, e) => s + e.amountKrw, 0);
            const personalSum = b.expenses
              .filter((e) => e.settlementType !== 'corporate_card')
              .reduce((s, e) => s + e.amountKrw, 0);
            const allowanceSum = b.allowances.reduce((s, a) => s + a.totalKrw, 0);
            const checkedNotes = b.entryNotes.filter((n) => n.checked).length;
            const checkRate = b.entryNotes.length > 0 ? Math.round((checkedNotes / b.entryNotes.length) * 100) : 0;
            const leader = b.members.find((m) => m.role === 'leader') || b.members[0];

            return (
              <div
                key={b.trip.id}
                onClick={() => onSelectTrip(b.trip.id)}
                className="bg-white rounded-xl border border-slate-200 p-5 hover:border-blue-400 hover:shadow-md transition cursor-pointer flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${STATUS_BADGE[b.trip.status]}`}>
                        {TRIP_STATUS_LABELS[b.trip.status]}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
                        {getDDayLabel(b.trip.startDate, b.trip.endDate)}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                        {REGION_GRADE_LABELS[b.trip.regionGrade]}
                      </span>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`"${b.trip.title}" 출장을 삭제할까요? (복구 불가)`)) {
                          void onDeleteTrip(b.trip.id);
                        }
                      }}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                      title="출장 삭제"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <h2 className="text-lg font-bold text-slate-900 mt-2.5">{b.trip.title}</h2>
                  <p className="text-xs text-slate-500 mt-1 line-clamp-2">{b.trip.purpose || '출장 목적 미입력'}</p>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600">
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">
                        {b.trip.destinationCountry} {b.trip.destinationCity}
                        {b.trip.organization ? ` · ${b.trip.organization}` : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        {b.trip.startDate} ~ {b.trip.endDate} ({nights}박 {days}일)
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>
                        {b.members.length === 0
                          ? '출장자 미등록'
                          : b.members.length === 1
                            ? `${leader?.nameKr} (${leader?.rank || '직급미정'})`
                            : `${leader?.nameKr} 외 ${b.members.length - 1}명 (총 ${b.members.length}명)`}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>사전 준비 체크 {checkRate}% · 회의록 {b.meetingMinutes.length}건</span>
                    </div>
                  </div>
                </div>

                {/* 경비 요약 스트립 */}
                <div className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
                  <div className="bg-slate-50 rounded-lg p-2">
                    <div className="text-slate-500 flex items-center gap-1">
                      <CreditCard className="w-3 h-3" /> 법인카드
                    </div>
                    <div className="font-bold text-slate-900 mt-0.5">{formatKrw(corpSum)}</div>
                  </div>
                  <div className="bg-blue-50/70 rounded-lg p-2">
                    <div className="text-blue-700">개인실비+제수당</div>
                    <div className="font-bold text-blue-900 mt-0.5">{formatKrw(personalSum + allowanceSum)}</div>
                  </div>
                  <div className="bg-emerald-50/70 rounded-lg p-2">
                    <div className="text-emerald-700">총 출장 경비</div>
                    <div className="font-bold text-emerald-900 mt-0.5">{formatKrw(corpSum + personalSum + allowanceSum)}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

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
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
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
    </div>
  );
};
