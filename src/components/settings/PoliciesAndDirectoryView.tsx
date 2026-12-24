import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  BookUser,
  Car,
  ChevronDown,
  ChevronUp,
  Coins,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { AllowancePolicy, MemberDirectoryEntry, REGION_GRADE_LABELS, RegionGrade } from '../../types/trip';
import {
  COMPANY_RANKS,
  DEFAULT_MILEAGE_RATE_KRW,
  SPECIAL_OVERSEAS_COUNTRIES,
} from '../../utils/allowanceCalc';
import { formatCurrency, uid } from '../../utils/format';

const MILEAGE_RATE_KEY = 'tripflow_mileage_rate_krw_v1';

export function getSavedMileageRateKrw(): number {
  try {
    const raw = localStorage.getItem(MILEAGE_RATE_KEY);
    const num = Number(raw);
    if (Number.isFinite(num) && num > 0) return num;
  } catch {
    // ignore
  }
  return DEFAULT_MILEAGE_RATE_KRW;
}

export function saveMileageRateKrw(rate: number): void {
  try {
    localStorage.setItem(MILEAGE_RATE_KEY, String(Math.max(0, Math.round(rate))));
  } catch {
    // ignore
  }
}

interface Props {
  policies: AllowancePolicy[];
  directory: MemberDirectoryEntry[];
  onSavePolicy: (p: AllowancePolicy) => Promise<void>;
  onDeletePolicy: (id: string) => Promise<void>;
  onResetPoliciesToOfficial: () => Promise<void>;
  onSaveDirectory: (entry: MemberDirectoryEntry) => Promise<void>;
  onDeleteDirectory: (id: string) => Promise<void>;
  onPromoteDirectoryMember: (entry: MemberDirectoryEntry, newRank: string, updatePreparingTrips: boolean) => Promise<number>;
}

const EMPTY_POLICY: Omit<AllowancePolicy, 'id'> = {
  rank: '부장',
  regionGrade: 'overseas_a',
  currency: 'USD',
  dailyAllowance: 90,
  mealAllowance: 60,
  mealType: 'cap',
  lodgingAllowance: 200,
  lodgingType: 'cap',
  prepAllowance: 0,
  notes: '',
};

const EMPTY_MEMBER: Omit<MemberDirectoryEntry, 'id'> = {
  nameKr: '',
  nameEn: '',
  department: '하이에어코리아',
  rank: '부장',
  phone: '',
  email: '',
  emergencyContact: '',
  notes: '',
};

export const PoliciesAndDirectoryView: React.FC<Props> = ({
  policies,
  directory,
  onSavePolicy,
  onDeletePolicy,
  onResetPoliciesToOfficial,
  onSaveDirectory,
  onDeleteDirectory,
  onPromoteDirectoryMember,
}) => {
  const [subTab, setSubTab] = useState<'policies' | 'directory'>('policies');
  const [regionFilter, setRegionFilter] = useState<RegionGrade>('domestic');
  const [showGuidelineInfo, setShowGuidelineInfo] = useState(false);

  const [editingPolicyId, setEditingPolicyId] = useState<string | null>(null);
  const [policyForm, setPolicyForm] = useState<Omit<AllowancePolicy, 'id'>>(EMPTY_POLICY);

  const [editingDirId, setEditingDirId] = useState<string | null>(null);
  const [memberForm, setMemberForm] = useState<Omit<MemberDirectoryEntry, 'id'>>(EMPTY_MEMBER);

  // 자차 마일리지 단가 (QHSEI-030 첨부 2, 기본 240원/km, 언제든 변경 가능)
  const [mileageRate, setMileageRate] = useState<number>(getSavedMileageRateKrw());
  const [mileageSavedMsg, setMileageSavedMsg] = useState('');

  // 내 직급(진급 시 변경) 빠른 설정 상태
  const primaryUser = useMemo(() => directory[0] || null, [directory]);
  const [myRankInput, setMyRankInput] = useState(primaryUser?.rank || '부장');
  const [updatePreparingOnPromote, setUpdatePreparingOnPromote] = useState(true);
  const [promoteMsg, setPromoteMsg] = useState('');

  const availableRanks = useMemo(() => {
    const set = new Set<string>([...COMPANY_RANKS, ...policies.map((p) => p.rank)]);
    return Array.from(set).filter(Boolean);
  }, [policies]);

  const filteredPolicies = useMemo(() => {
    const rankOrder = new Map<string, number>(COMPANY_RANKS.map((r, i) => [r, i]));
    return policies
      .filter((p) => p.regionGrade === regionFilter)
      .sort((a, b) => {
        const ra = rankOrder.has(a.rank) ? rankOrder.get(a.rank)! : 99;
        const rb = rankOrder.has(b.rank) ? rankOrder.get(b.rank)! : 99;
        return ra - rb;
      });
  }, [policies, regionFilter]);

  const handleSubmitPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policyForm.rank.trim()) return;
    await onSavePolicy({ id: editingPolicyId || uid(), ...policyForm });
    setEditingPolicyId(null);
    setPolicyForm(EMPTY_POLICY);
  };

  const startEditPolicy = (p: AllowancePolicy) => {
    setEditingPolicyId(p.id);
    setPolicyForm({
      rank: p.rank,
      regionGrade: p.regionGrade,
      currency: p.currency,
      dailyAllowance: p.dailyAllowance,
      mealAllowance: p.mealAllowance,
      mealType: p.mealType || 'cap',
      lodgingAllowance: p.lodgingAllowance,
      lodgingType: p.lodgingType,
      prepAllowance: p.prepAllowance,
      notes: p.notes,
    });
  };

  const handleSubmitMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberForm.nameKr.trim()) return;
    await onSaveDirectory({ id: editingDirId || uid(), ...memberForm });
    setEditingDirId(null);
    setMemberForm(EMPTY_MEMBER);
  };

  const startEditMember = (d: MemberDirectoryEntry) => {
    setEditingDirId(d.id);
    setMemberForm({
      nameKr: d.nameKr,
      nameEn: d.nameEn,
      department: d.department,
      rank: d.rank,
      phone: d.phone,
      email: d.email,
      emergencyContact: d.emergencyContact,
      notes: d.notes,
    });
  };

  const handleSaveMyRank = async () => {
    const trimmed = myRankInput.trim();
    if (!trimmed) return;
    if (primaryUser) {
      const updatedCount = await onPromoteDirectoryMember(primaryUser, trimmed, updatePreparingOnPromote);
      setPromoteMsg(
        `직급이 "${trimmed}"(으)로 변경되었습니다.${
          updatedCount > 0 ? ` (출장 준비중 일정 ${updatedCount}건의 직급·제수당 자동 재계산 완료)` : ''
        }`
      );
      setTimeout(() => setPromoteMsg(''), 5000);
    } else {
      await onSaveDirectory({
        id: uid(),
        nameKr: '사용자(본인)',
        nameEn: '',
        department: '하이에어코리아',
        rank: trimmed,
        phone: '',
        email: '',
        emergencyContact: '',
        notes: '',
      });
      setPromoteMsg(`기본 직급이 "${trimmed}"(으)로 저장되었습니다.`);
      setTimeout(() => setPromoteMsg(''), 4000);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">출장경비지침(QHSEI-030) · 출장자 주소록</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            하이에어코리아(주) 출장경비관리지침서(QHSEI-030 Rev.6) 기준이 반영되어 있으며, 규정 개정·진급 시 모든 항목을 직접 수정할 수 있습니다.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowGuidelineInfo((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
        >
          <BookOpen className="w-3.5 h-3.5 text-blue-700" />
          QHSEI-030 핵심 규정 보기
          {showGuidelineInfo ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* QHSEI-030(R6) 핵심 규정 요약 */}
      {showGuidelineInfo && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 text-xs text-slate-700 space-y-2">
          <div className="font-bold text-blue-950">하이에어코리아(주) 출장경비관리지침서 QHSEI-030 (개정 6) 요약</div>
          <ul className="list-disc pl-4 space-y-1">
            <li>
              <strong>지역 구분 (6.2.2)</strong> — 특별지역(22개국): {SPECIAL_OVERSEAS_COUNTRIES.join(', ')} / 일반지역: 그 외 국가(중국·동남아 등)
            </li>
            <li>
              <strong>국내 출장 (6.1.1)</strong> — 임원(회장~이사): 교통·숙박·식비 실비정산 / 부장~현장직: 교통비 실비, 숙박 70,000원/박·식비(3식) 30,000원/일 한도 내 실비
            </li>
            <li>
              <strong>해외 출장 (6.2.1)</strong> — 제수당(정액/일): 회장 $170, 사장 $140, 전무·상무·이사 $110, 부장·차장 $90, 과장~현장직 $80 / 부장~현장직 숙박·식비는 특지($200·$60), 일반($150·$50) 한도 내 실비 (항공 E-class 실비)
            </li>
            <li>
              <strong>식사 포함 숙박 (6.2.3)</strong> — 식사가 숙박비에 포함된 경우 숙박비+식비 합산 한도 내 실비 지급. 해외 15일 초과 시 대표이사 별도 승인.
            </li>
            <li>
              <strong>직급 변경 (4.3)</strong> — 출장 중 직급 변경 시 출발 시 직급 기준 적용 (출발 전 준비중 출장은 새 직급 반영).
            </li>
            <li>
              <strong>정산·위임전결 (AD-023)</strong> — 해외출장 회장님 결재(복귀 후 5일 이내 출장보고서 첨부), 국내출장 50만원 이하 사장님 / 50만원 초과 회장님(3박 이상 출장경비정산서). 복귀일 환율 일괄적용.
            </li>
            <li>
              <strong>자차 마일리지 (첨부 2)</strong> — 차량종합보험 가입 필수, 운행거리(km) × {mileageRate.toLocaleString()}원 + 통행료 실비.
            </li>
          </ul>
        </div>
      )}

      {/* 내 직급 빠른 변경 카드 (승진/진급 대응) */}
      <div className="bg-white rounded-xl border border-indigo-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
            <Award className="w-4 h-4" />
          </div>
          <div className="text-xs space-y-0.5">
            <div className="font-bold text-slate-900">
              내 직급 설정 {primaryUser ? `(${primaryUser.nameKr} · 현재: ${primaryUser.rank || '미설정'})` : ''}
            </div>
            <p className="text-slate-500">
              진급하거나 직급 체계가 바뀔 때 여기서 바로 변경할 수 있습니다. 변경된 직급의 제수당·숙박·식비 한도가 즉시 적용됩니다.
            </p>
            <label className="inline-flex items-center gap-1.5 pt-1 text-[11px] text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={updatePreparingOnPromote}
                onChange={(e) => setUpdatePreparingOnPromote(e.target.checked)}
                className="accent-indigo-700"
              />
              출발 전(준비중) 출장의 직급 및 제수당도 새 직급으로 자동 재계산 (출발 후·정산 완료 출장은 기존 직급 유지)
            </label>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={availableRanks.includes(myRankInput) ? myRankInput : '__custom__'}
            onChange={(e) => {
              if (e.target.value !== '__custom__') setMyRankInput(e.target.value);
            }}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
          >
            {availableRanks.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
            <option value="__custom__">직접 입력</option>
          </select>
          <input
            value={myRankInput}
            onChange={(e) => setMyRankInput(e.target.value)}
            placeholder="직급 입력"
            className="w-24 px-2.5 py-1.5 border border-slate-300 rounded-lg"
          />
          <button
            type="button"
            onClick={() => void handleSaveMyRank()}
            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-indigo-700 text-white font-bold hover:bg-indigo-800 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            내 직급 저장
          </button>
        </div>
      </div>
      {promoteMsg && (
        <div className="text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2">
          {promoteMsg}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setSubTab('policies')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold ${
            subTab === 'policies' ? 'bg-blue-700 text-white' : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          <Coins className="w-4 h-4" />
          직급별 경비·제수당 기준표 ({policies.length})
        </button>
        <button
          onClick={() => setSubTab('directory')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold ${
            subTab === 'directory' ? 'bg-blue-700 text-white' : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          <BookUser className="w-4 h-4" />
          사내 출장자 주소록 ({directory.length})
        </button>
      </div>

      {subTab === 'policies' ? (
        <div className="space-y-4">
          {/* 자차 마일리지 단가 설정 (언제든 수정 가능) */}
          <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Car className="w-4 h-4 text-slate-600 shrink-0" />
              <span className="font-bold text-slate-800">국내 자차 출장 마일리지 단가 (QHSEI-030 첨부 2)</span>
              <span className="text-slate-500">통행료 실비 별도 · 종합보험 가입 차량</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={mileageRate}
                onChange={(e) => setMileageRate(Number(e.target.value) || 0)}
                className="w-24 px-2.5 py-1 border border-slate-300 rounded-lg text-right font-semibold"
              />
              <span className="text-slate-600">원 / km</span>
              <button
                type="button"
                onClick={() => {
                  saveMileageRateKrw(mileageRate);
                  setMileageSavedMsg(`마일리지 단가(${mileageRate.toLocaleString()}원/km) 저장됨`);
                  setTimeout(() => setMileageSavedMsg(''), 3000);
                }}
                className="px-3 py-1 rounded-lg bg-slate-800 text-white font-semibold hover:bg-slate-900"
              >
                저장
              </button>
              {mileageSavedMsg && <span className="text-emerald-700 font-semibold">{mileageSavedMsg}</span>}
            </div>
          </div>

          {/* 기준표 추가 / 수정 폼 */}
          <form onSubmit={handleSubmitPolicy} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-800">
                {editingPolicyId ? '직급별 기준 수정 중 (저장 시 즉시 반영)' : '직급별 경비·제수당 기준 추가'}
              </h3>
              <div className="flex items-center gap-2">
                {editingPolicyId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPolicyId(null);
                      setPolicyForm(EMPTY_POLICY);
                    }}
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
                  >
                    <X className="w-3.5 h-3.5" /> 수정 취소
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        '직급별 기준표를 하이에어코리아 공식 지침서 QHSEI-030(R6) 기본값으로 초기화할까요?'
                      )
                    ) {
                      void onResetPoliciesToOfficial();
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-slate-300 text-slate-600 hover:bg-slate-50"
                >
                  <RotateCcw className="w-3 h-3" /> QHSEI-030 기본값 복원
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">직급 *</label>
                <input
                  required
                  list="policy-rank-list"
                  value={policyForm.rank}
                  onChange={(e) => setPolicyForm({ ...policyForm, rank: e.target.value })}
                  placeholder="예: 부장, 이사"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
                <datalist id="policy-rank-list">
                  {availableRanks.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">지역 등급</label>
                <select
                  value={policyForm.regionGrade}
                  onChange={(e) => {
                    const rg = e.target.value as RegionGrade;
                    setPolicyForm({
                      ...policyForm,
                      regionGrade: rg,
                      currency: rg === 'domestic' ? 'KRW' : 'USD',
                    });
                  }}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                >
                  {(Object.keys(REGION_GRADE_LABELS) as RegionGrade[]).map((k) => (
                    <option key={k} value={k}>
                      {REGION_GRADE_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">기준 통화</label>
                <select
                  value={policyForm.currency}
                  onChange={(e) => setPolicyForm({ ...policyForm, currency: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="KRW">KRW (원)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="JPY">JPY (¥)</option>
                  <option value="CNY">CNY (¥)</option>
                  <option value="NOK">NOK (kr)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">제수당 / 일비 (1일 정액)</label>
                <input
                  type="number"
                  value={policyForm.dailyAllowance}
                  onChange={(e) => setPolicyForm({ ...policyForm, dailyAllowance: Number(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-600 mb-1">식비 (1일 3식, 0=한도없음)</label>
                <input
                  type="number"
                  value={policyForm.mealAllowance}
                  onChange={(e) => setPolicyForm({ ...policyForm, mealAllowance: Number(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">식비 적용방식</label>
                <select
                  value={policyForm.mealType || 'cap'}
                  onChange={(e) => setPolicyForm({ ...policyForm, mealType: e.target.value as 'cap' | 'fixed' })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="cap">한도 내 실비 (QHSEI-030)</option>
                  <option value="fixed">정액 수당 지급 (1일당)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">숙박비 (1박, 0=한도없음)</label>
                <input
                  type="number"
                  value={policyForm.lodgingAllowance}
                  onChange={(e) => setPolicyForm({ ...policyForm, lodgingAllowance: Number(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">숙박비 적용방식</label>
                <select
                  value={policyForm.lodgingType}
                  onChange={(e) => setPolicyForm({ ...policyForm, lodgingType: e.target.value as 'cap' | 'fixed' })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="cap">한도 내 실비 (QHSEI-030)</option>
                  <option value="fixed">정액 수당 지급 (1박당)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
              <div>
                <input
                  type="number"
                  value={policyForm.prepAllowance}
                  onChange={(e) => setPolicyForm({ ...policyForm, prepAllowance: Number(e.target.value) || 0 })}
                  placeholder="준비금 (선택, 회당)"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <input
                value={policyForm.notes}
                onChange={(e) => setPolicyForm({ ...policyForm, notes: e.target.value })}
                placeholder="비고 / 사내 규정 메모 (예: 항공 E-class 실비)"
                className="sm:col-span-2 px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 px-4 py-1.5 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                {editingPolicyId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                {editingPolicyId ? '기준 수정 저장' : '기준 추가'}
              </button>
            </div>
          </form>

          {/* 지역 필터 */}
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                { id: 'domestic' as RegionGrade, label: '국내 출장' },
                { id: 'overseas_a' as RegionGrade, label: '해외 특별지역' },
                { id: 'overseas_b' as RegionGrade, label: '해외 일반지역' },
                ...(policies.some((p) => p.regionGrade === 'overseas_c')
                  ? [{ id: 'overseas_c' as RegionGrade, label: '해외 기타지역' }]
                  : []),
              ]
            ).map((f) => {
              const cnt = policies.filter((p) => p.regionGrade === f.id).length;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRegionFilter(f.id)}
                  className={`px-3 py-1 rounded-lg font-semibold ${
                    regionFilter === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {f.label} ({cnt})
                </button>
              );
            })}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5">직급</th>
                  <th className="px-3 py-2.5">지역 구분</th>
                  <th className="px-3 py-2.5">제수당(1일 정액)</th>
                  <th className="px-3 py-2.5">식비(1일 3식)</th>
                  <th className="px-3 py-2.5">숙박비(1박)</th>
                  <th className="px-3 py-2.5">비고</th>
                  <th className="px-3 py-2.5 text-right">수정/삭제</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPolicies.map((p) => {
                  const isMyRank = primaryUser?.rank && primaryUser.rank === p.rank;
                  return (
                    <tr
                      key={p.id}
                      className={
                        editingPolicyId === p.id
                          ? 'bg-blue-50/70'
                          : isMyRank
                            ? 'bg-indigo-50/40 hover:bg-indigo-50/70'
                            : 'hover:bg-slate-50'
                      }
                    >
                      <td className="px-3 py-2 font-semibold text-slate-900 whitespace-nowrap">
                        {p.rank}
                        {isMyRank && (
                          <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold">
                            내 직급
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {p.regionGrade === 'domestic'
                          ? '국내'
                          : p.regionGrade === 'overseas_a'
                            ? '해외 특지'
                            : p.regionGrade === 'overseas_b'
                              ? '해외 일반'
                              : '해외 기타'}
                      </td>
                      <td className="px-3 py-2 font-bold text-indigo-900 whitespace-nowrap">
                        {p.dailyAllowance > 0 ? formatCurrency(p.dailyAllowance, p.currency) : '-'}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {p.mealAllowance > 0 ? (
                          <>
                            {formatCurrency(p.mealAllowance, p.currency)}{' '}
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              {(p.mealType || 'cap') === 'cap' ? '실비한도' : '정액지급'}
                            </span>
                          </>
                        ) : (
                          <span className="text-slate-500">실비(무제한)</span>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {p.lodgingAllowance > 0 ? (
                          <>
                            {formatCurrency(p.lodgingAllowance, p.currency)}{' '}
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              {p.lodgingType === 'cap' ? '실비한도' : '정액지급'}
                            </span>
                          </>
                        ) : (
                          <span className="text-slate-500">실비(무제한)</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-500 max-w-[260px] truncate" title={p.notes}>
                        {p.notes}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <button
                          onClick={() => startEditPolicy(p)}
                          className="p-1 text-slate-400 hover:text-blue-700 mr-1"
                          title="기준 수정"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => void onDeletePolicy(p.id)}
                          className="p-1 text-slate-400 hover:text-red-600"
                          title="기준 삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <form onSubmit={handleSubmitMember} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800">
                {editingDirId ? '주소록 인원 수정 중 (직급 변경 포함)' : '사내 출장자 주소록 등록'}
              </h3>
              {editingDirId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingDirId(null);
                    setMemberForm(EMPTY_MEMBER);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
                >
                  <X className="w-3.5 h-3.5" /> 수정 취소
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <input
                required
                placeholder="성명 (한글) *"
                value={memberForm.nameKr}
                onChange={(e) => setMemberForm({ ...memberForm, nameKr: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="영문 성명 (여권 기준)"
                value={memberForm.nameEn}
                onChange={(e) => setMemberForm({ ...memberForm, nameEn: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="소속/부서"
                value={memberForm.department}
                onChange={(e) => setMemberForm({ ...memberForm, department: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <div>
                <input
                  list="member-rank-list"
                  placeholder="직급 (예: 부장, 이사)"
                  value={memberForm.rank}
                  onChange={(e) => setMemberForm({ ...memberForm, rank: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
                <datalist id="member-rank-list">
                  {availableRanks.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </div>
              <input
                placeholder="개인 연락처 (휴대폰)"
                value={memberForm.phone}
                onChange={(e) => setMemberForm({ ...memberForm, phone: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="이메일"
                value={memberForm.email}
                onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <input
                placeholder="비상연락처"
                value={memberForm.emergencyContact}
                onChange={(e) => setMemberForm({ ...memberForm, emergencyContact: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 px-3 py-1.5 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                <Save className="w-3.5 h-3.5" />
                {editingDirId ? '수정 저장' : '주소록 저장'}
              </button>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5">성명 (영문)</th>
                  <th className="px-3 py-2.5">소속</th>
                  <th className="px-3 py-2.5">직급</th>
                  <th className="px-3 py-2.5">개인연락처</th>
                  <th className="px-3 py-2.5">이메일</th>
                  <th className="px-3 py-2.5">비상연락처</th>
                  <th className="px-3 py-2.5 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {directory.map((d) => (
                  <tr key={d.id} className={editingDirId === d.id ? 'bg-blue-50/70' : 'hover:bg-slate-50'}>
                    <td className="px-3 py-2 font-semibold text-slate-900">
                      {d.nameKr} {d.nameEn && <span className="text-slate-400 font-normal">({d.nameEn})</span>}
                    </td>
                    <td className="px-3 py-2">{d.department}</td>
                    <td className="px-3 py-2">
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 font-semibold">
                        {d.rank || '미설정'}
                      </span>
                    </td>
                    <td className="px-3 py-2">{d.phone}</td>
                    <td className="px-3 py-2">{d.email}</td>
                    <td className="px-3 py-2 text-slate-500">{d.emergencyContact}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <button
                        onClick={() => startEditMember(d)}
                        className="p-1 text-slate-400 hover:text-blue-700 mr-1"
                        title="수정 (진급 시 직급 변경)"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => void onDeleteDirectory(d.id)} className="p-1 text-slate-400 hover:text-red-600">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
