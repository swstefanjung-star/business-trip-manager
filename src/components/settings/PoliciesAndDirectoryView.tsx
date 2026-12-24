import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  BookUser,
  Check,
  ChevronDown,
  ChevronRight,
  Globe,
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
  SPECIAL_OVERSEAS_COUNTRIES,
  findMatchingPolicy,
} from '../../utils/allowanceCalc';
import { formatCurrency, uid } from '../../utils/format';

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

const MY_OVERSEAS_REGIONS: {
  grade: 'overseas_a' | 'overseas_b';
  title: string;
  subtitle: string;
  badgeClass: string;
  defaultDaily: number;
  defaultLodging: number;
  defaultMeal: number;
}[] = [
  {
    grade: 'overseas_a',
    title: '해외 특별지역',
    subtitle: '유럽 · 미주 · 일본 · 노르웨이 등 22개국',
    badgeClass: 'bg-indigo-100 text-indigo-800',
    defaultDaily: 90,
    defaultLodging: 200,
    defaultMeal: 60,
  },
  {
    grade: 'overseas_b',
    title: '해외 일반지역',
    subtitle: '중국 · 동남아 등 특별지역 외 국가',
    badgeClass: 'bg-sky-100 text-sky-800',
    defaultDaily: 90,
    defaultLodging: 150,
    defaultMeal: 50,
  },
];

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
  // 접힘 섹션 (규정·전체 기준표·주소록은 따로 들어가지 않는 이상 접어둠)
  const [showDirectorySection, setShowDirectorySection] = useState(false);
  const [showMemberForm, setShowMemberForm] = useState(false);
  const [showCompanyRulesSection, setShowCompanyRulesSection] = useState(false);
  const [showPolicyAddForm, setShowPolicyAddForm] = useState(false);
  const [regionFilter, setRegionFilter] = useState<RegionGrade>('overseas_a');

  // 내 직급 설정 (진급 시 변경)
  const primaryUser = useMemo(() => directory[0] || null, [directory]);
  const [myRankInput, setMyRankInput] = useState(primaryUser?.rank || '부장');
  const [customRankMode, setCustomRankMode] = useState(false);
  const [updatePreparingOnPromote, setUpdatePreparingOnPromote] = useState(true);
  const [promoteMsg, setPromoteMsg] = useState('');

  useEffect(() => {
    if (primaryUser?.rank) {
      setMyRankInput(primaryUser.rank);
    }
  }, [primaryUser?.rank]);

  // 내 해외 출장 기준 카드 인라인 수정
  const [quickEditGrade, setQuickEditGrade] = useState<'overseas_a' | 'overseas_b' | null>(null);
  const [quickForm, setQuickForm] = useState({
    currency: 'USD',
    dailyAllowance: 90,
    lodgingAllowance: 200,
    mealAllowance: 60,
  });
  const [quickSavedMsg, setQuickSavedMsg] = useState('');

  // 전체 기준표 수정/추가 폼 (접힘 아코디언 내부)
  const [editingPolicyId, setEditingPolicyId] = useState<string | null>(null);
  const [policyForm, setPolicyForm] = useState<Omit<AllowancePolicy, 'id'>>(EMPTY_POLICY);

  // 주소록 수정/추가 폼 (접힘 아코디언 내부)
  const [editingDirId, setEditingDirId] = useState<string | null>(null);
  const [memberForm, setMemberForm] = useState<Omit<MemberDirectoryEntry, 'id'>>(EMPTY_MEMBER);

  const availableRanks = useMemo(() => {
    const set = new Set<string>([...COMPANY_RANKS, ...policies.map((p) => p.rank)]);
    return Array.from(set).filter(Boolean);
  }, [policies]);

  const activeMyRank = (primaryUser?.rank || myRankInput || '부장').trim();

  const myOverseasPolicies = useMemo(() => {
    return MY_OVERSEAS_REGIONS.map((region) => {
      const exact = policies.find((p) => p.rank === activeMyRank && p.regionGrade === region.grade);
      const matched = exact || findMatchingPolicy(policies, activeMyRank, region.grade);
      return {
        ...region,
        policy: matched || null,
        isExactMatch: Boolean(exact),
      };
    });
  }, [policies, activeMyRank]);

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

  const handleSaveMyRank = async () => {
    const trimmed = myRankInput.trim();
    if (!trimmed) return;
    if (primaryUser) {
      const updatedCount = await onPromoteDirectoryMember(primaryUser, trimmed, updatePreparingOnPromote);
      setPromoteMsg(
        `직급이 "${trimmed}"(으)로 변경되었습니다.${
          updatedCount > 0 ? ` (준비중 출장 ${updatedCount}건 제수당 자동 재계산 완료)` : ''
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
      setPromoteMsg(`내 직급이 "${trimmed}"(으)로 저장되었습니다.`);
      setTimeout(() => setPromoteMsg(''), 4000);
    }
    setCustomRankMode(false);
  };

  const openQuickEdit = (
    grade: 'overseas_a' | 'overseas_b',
    existing: AllowancePolicy | null,
    defaults: { defaultDaily: number; defaultLodging: number; defaultMeal: number }
  ) => {
    setQuickEditGrade(grade);
    setQuickForm({
      currency: existing?.currency || 'USD',
      dailyAllowance: existing ? existing.dailyAllowance : defaults.defaultDaily,
      lodgingAllowance: existing ? existing.lodgingAllowance : defaults.defaultLodging,
      mealAllowance: existing ? existing.mealAllowance : defaults.defaultMeal,
    });
  };

  const handleSaveQuickPolicy = async (
    grade: 'overseas_a' | 'overseas_b',
    existing: AllowancePolicy | null,
    isExactMatch: boolean
  ) => {
    const next: AllowancePolicy =
      existing && isExactMatch
        ? {
            ...existing,
            currency: quickForm.currency,
            dailyAllowance: quickForm.dailyAllowance,
            lodgingAllowance: quickForm.lodgingAllowance,
            mealAllowance: quickForm.mealAllowance,
          }
        : {
            id: uid(),
            rank: activeMyRank,
            regionGrade: grade,
            currency: quickForm.currency,
            dailyAllowance: quickForm.dailyAllowance,
            mealAllowance: quickForm.mealAllowance,
            mealType: existing?.mealType || 'cap',
            lodgingAllowance: quickForm.lodgingAllowance,
            lodgingType: existing?.lodgingType || 'cap',
            prepAllowance: existing?.prepAllowance || 0,
            notes: existing?.notes || '항공 E-class 실비',
          };

    await onSavePolicy(next);
    setQuickEditGrade(null);
    setQuickSavedMsg(
      `${activeMyRank} · ${grade === 'overseas_a' ? '해외 특별지역' : '해외 일반지역'} 기준이 저장되었습니다.`
    );
    setTimeout(() => setQuickSavedMsg(''), 3500);
  };

  const handleSubmitPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policyForm.rank.trim()) return;
    await onSavePolicy({ id: editingPolicyId || uid(), ...policyForm });
    setEditingPolicyId(null);
    setPolicyForm(EMPTY_POLICY);
    setShowPolicyAddForm(false);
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
    setShowPolicyAddForm(true);
  };

  const handleSubmitMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberForm.nameKr.trim()) return;
    await onSaveDirectory({ id: editingDirId || uid(), ...memberForm });
    setEditingDirId(null);
    setMemberForm(EMPTY_MEMBER);
    setShowMemberForm(false);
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
    setShowMemberForm(true);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">설정</h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
          내 직급과 해외 출장 제수당·실비 한도 기준을 관리합니다.
        </p>
      </div>

      {/* 1. 내 직급 설정 */}
      <section className="bg-white rounded-2xl border border-indigo-200 p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                내 직급 설정
                <span className="text-xs font-extrabold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                  {activeMyRank}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {primaryUser ? `${primaryUser.nameKr} · ` : ''}진급 시 직급을 바꾸면 아래 해외 출장 기준이 즉시 전환됩니다.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={!customRankMode && availableRanks.includes(myRankInput) ? myRankInput : '__custom__'}
            onChange={(e) => {
              if (e.target.value === '__custom__') {
                setCustomRankMode(true);
              } else {
                setCustomRankMode(false);
                setMyRankInput(e.target.value);
              }
            }}
            className="px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold text-slate-800"
          >
            {availableRanks.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
            <option value="__custom__">직접 입력...</option>
          </select>

          {(customRankMode || !availableRanks.includes(myRankInput)) && (
            <input
              value={myRankInput}
              onChange={(e) => setMyRankInput(e.target.value)}
              placeholder="직급명 입력"
              className="w-28 px-3 py-2 border border-slate-300 rounded-xl"
            />
          )}

          <button
            type="button"
            onClick={() => void handleSaveMyRank()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-700 text-white font-bold hover:bg-indigo-800 active:scale-[0.99] transition whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            직급 저장
          </button>
        </div>

        <label className="inline-flex items-start gap-2 text-[11px] text-slate-600 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={updatePreparingOnPromote}
            onChange={(e) => setUpdatePreparingOnPromote(e.target.checked)}
            className="mt-0.5 accent-indigo-700"
          />
          <span>출발 전(준비중) 출장의 직급·제수당도 새 직급 기준으로 자동 재계산</span>
        </label>

        {promoteMsg && (
          <div className="text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
            {promoteMsg}
          </div>
        )}
      </section>

      {/* 2. 내 해외 출장 제수당 · 실비 한도 (본인 직급 기준만 깔끔하게 표시) */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-blue-700" />
            <h2 className="text-sm font-bold text-slate-900">
              내 해외 출장 기준 ({activeMyRank})
            </h2>
          </div>
          <span className="text-[11px] text-slate-400">해외출장 전용 · 직접 수정 가능</span>
        </div>

        {quickSavedMsg && (
          <div className="text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            {quickSavedMsg}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {myOverseasPolicies.map((item) => {
            const p = item.policy;
            const currency = p?.currency || 'USD';
            const isEditing = quickEditGrade === item.grade;

            return (
              <div
                key={item.grade}
                className={`rounded-xl border p-3.5 space-y-3 transition ${
                  isEditing ? 'border-blue-400 bg-blue-50/30' : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-md ${item.badgeClass}`}>
                      {item.title}
                    </span>
                    <div className="text-[11px] text-slate-500 mt-1">{item.subtitle}</div>
                  </div>
                  {!isEditing && (
                    <button
                      type="button"
                      onClick={() => openQuickEdit(item.grade, p, item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 shrink-0"
                    >
                      <Pencil className="w-3 h-3" /> 수정
                    </button>
                  )}
                </div>

                {isEditing ? (
                  <div className="space-y-2.5 text-xs pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">기준 통화</label>
                        <select
                          value={quickForm.currency}
                          onChange={(e) => setQuickForm({ ...quickForm, currency: e.target.value })}
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="USD">USD ($)</option>
                          <option value="EUR">EUR (€)</option>
                          <option value="JPY">JPY (¥)</option>
                          <option value="CNY">CNY (¥)</option>
                          <option value="KRW">KRW (원)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">제수당 (1일 정액)</label>
                        <input
                          type="number"
                          value={quickForm.dailyAllowance}
                          onChange={(e) =>
                            setQuickForm({ ...quickForm, dailyAllowance: Number(e.target.value) || 0 })
                          }
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">숙박 한도 (1박, 0=무제한)</label>
                        <input
                          type="number"
                          value={quickForm.lodgingAllowance}
                          onChange={(e) =>
                            setQuickForm({ ...quickForm, lodgingAllowance: Number(e.target.value) || 0 })
                          }
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">식비 한도 (1일, 0=무제한)</label>
                        <input
                          type="number"
                          value={quickForm.mealAllowance}
                          onChange={(e) =>
                            setQuickForm({ ...quickForm, mealAllowance: Number(e.target.value) || 0 })
                          }
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setQuickEditGrade(null)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-600 font-semibold hover:bg-slate-50"
                      >
                        취소
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveQuickPolicy(item.grade, p, item.isExactMatch)}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-blue-700 text-white font-bold hover:bg-blue-800"
                      >
                        <Save className="w-3.5 h-3.5" /> 저장
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="bg-white rounded-lg border border-slate-200/80 py-2 px-1.5">
                      <div className="text-[10px] font-semibold text-slate-500">제수당 (1일)</div>
                      <div className="text-sm font-extrabold text-indigo-900 mt-0.5">
                        {p && p.dailyAllowance > 0 ? formatCurrency(p.dailyAllowance, currency) : '-'}
                      </div>
                      <div className="text-[10px] text-slate-400">정액</div>
                    </div>
                    <div className="bg-white rounded-lg border border-slate-200/80 py-2 px-1.5">
                      <div className="text-[10px] font-semibold text-slate-500">숙박 (1박)</div>
                      <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                        {p && p.lodgingAllowance > 0 ? formatCurrency(p.lodgingAllowance, currency) : '실비'}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {p && p.lodgingAllowance > 0
                          ? p.lodgingType === 'cap'
                            ? '실비한도'
                            : '정액'
                          : '무제한'}
                      </div>
                    </div>
                    <div className="bg-white rounded-lg border border-slate-200/80 py-2 px-1.5">
                      <div className="text-[10px] font-semibold text-slate-500">식비 (1일)</div>
                      <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                        {p && p.mealAllowance > 0 ? formatCurrency(p.mealAllowance, currency) : '실비'}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {p && p.mealAllowance > 0
                          ? (p.mealType || 'cap') === 'cap'
                            ? '실비한도'
                            : '정액'
                          : '무제한'}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. 사내 출장자 주소록 (기본 접힘) */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowDirectorySection((v) => !v)}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 transition"
        >
          <div className="flex items-center gap-2.5">
            <BookUser className="w-4 h-4 text-slate-600 shrink-0" />
            <div>
              <div className="text-sm font-bold text-slate-800">
                사내 출장자 주소록 <span className="text-xs font-semibold text-slate-400">({directory.length}명)</span>
              </div>
              <div className="text-[11px] text-slate-500">동행자 빠른 불러오기용 연락처·영문성명 관리</div>
            </div>
          </div>
          {showDirectorySection ? (
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          )}
        </button>

        {showDirectorySection && (
          <div className="border-t border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500">등록된 인원은 출장 인원 추가 시 한 번에 선택할 수 있습니다.</span>
              <button
                type="button"
                onClick={() => {
                  if (showMemberForm) {
                    setShowMemberForm(false);
                    setEditingDirId(null);
                    setMemberForm(EMPTY_MEMBER);
                  } else {
                    setShowMemberForm(true);
                  }
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-700 text-white hover:bg-blue-800 shrink-0"
              >
                {showMemberForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                {showMemberForm ? '닫기' : '인원 추가'}
              </button>
            </div>

            {showMemberForm && (
              <form onSubmit={handleSubmitMember} className="bg-slate-50 rounded-xl border border-slate-200 p-3.5 space-y-3">
                <div className="text-xs font-bold text-slate-800">
                  {editingDirId ? '주소록 인원 수정' : '새 출장자 등록'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 text-xs">
                  <input
                    required
                    placeholder="성명 (한글) *"
                    value={memberForm.nameKr}
                    onChange={(e) => setMemberForm({ ...memberForm, nameKr: e.target.value })}
                    className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                  <input
                    placeholder="영문 성명 (여권 기준)"
                    value={memberForm.nameEn}
                    onChange={(e) => setMemberForm({ ...memberForm, nameEn: e.target.value })}
                    className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                  <input
                    placeholder="소속/부서"
                    value={memberForm.department}
                    onChange={(e) => setMemberForm({ ...memberForm, department: e.target.value })}
                    className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                  <div>
                    <input
                      list="member-rank-list"
                      placeholder="직급 (예: 부장, 이사)"
                      value={memberForm.rank}
                      onChange={(e) => setMemberForm({ ...memberForm, rank: e.target.value })}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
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
                    className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                  <input
                    placeholder="이메일"
                    value={memberForm.email}
                    onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })}
                    className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                  <input
                    placeholder="비상연락처"
                    value={memberForm.emergencyContact}
                    onChange={(e) => setMemberForm({ ...memberForm, emergencyContact: e.target.value })}
                    className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1 px-3 py-2 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {editingDirId ? '수정 저장' : '주소록 저장'}
                  </button>
                </div>
              </form>
            )}

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {directory.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400">등록된 출장자가 없습니다.</div>
              ) : (
                directory.map((d) => (
                  <div
                    key={d.id}
                    className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
                      editingDirId === d.id ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-slate-900">{d.nameKr}</span>
                        {d.nameEn && <span className="text-slate-400">({d.nameEn})</span>}
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 font-semibold text-[11px]">
                          {d.rank || '미설정'}
                        </span>
                        {d.department && <span className="text-slate-500">{d.department}</span>}
                      </div>
                      {(d.phone || d.email) && (
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {[d.phone, d.email].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditMember(d)}
                        className="p-1.5 text-slate-400 hover:text-blue-700 rounded-lg hover:bg-slate-100"
                        title="수정"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteDirectory(d.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-slate-100"
                        title="삭제"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </section>

      {/* 4. 회사 전체 규정(QHSEI-030) · 전 직급 기준표 (기본 접힘 — 필요할 때만 열어봄) */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowCompanyRulesSection((v) => !v)}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 transition"
        >
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-4 h-4 text-slate-600 shrink-0" />
            <div>
              <div className="text-sm font-bold text-slate-800">
                회사 규정(QHSEI-030) · 전 직급 기준표
              </div>
              <div className="text-[11px] text-slate-500">
                규정 개정 시에만 펼쳐서 확인하거나 전 직급 기준을 수정하세요.
              </div>
            </div>
          </div>
          {showCompanyRulesSection ? (
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          )}
        </button>

        {showCompanyRulesSection && (
          <div className="border-t border-slate-200 p-4 space-y-4">
            {/* QHSEI-030(R6) 핵심 규정 요약 (해외출장 중심) */}
            <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 text-xs text-slate-700 space-y-1.5">
              <div className="font-bold text-blue-950">하이에어코리아(주) 출장경비관리지침서 QHSEI-030 (Rev.6) 요약</div>
              <ul className="list-disc pl-4 space-y-1">
                <li>
                  <strong>지역 구분 (6.2.2)</strong> — 특별지역(22개국): {SPECIAL_OVERSEAS_COUNTRIES.join(', ')} / 일반지역: 그 외 국가(중국·동남아 등)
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
                  <strong>정산·위임전결 (AD-023)</strong> — 해외출장 회장님 결재(복귀 후 5일 이내 출장보고서 첨부). 복귀일 환율 일괄적용.
                </li>
              </ul>
            </div>

            {/* 상단 도구: 지역 필터 + 기준 추가 / 기본값 복원 */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'overseas_a' as RegionGrade, label: '해외 특별지역' },
                    { id: 'overseas_b' as RegionGrade, label: '해외 일반지역' },
                    ...(policies.some((p) => p.regionGrade === 'overseas_c')
                      ? [{ id: 'overseas_c' as RegionGrade, label: '해외 기타' }]
                      : []),
                    { id: 'domestic' as RegionGrade, label: '국내 (참고)' },
                  ]
                ).map((f) => {
                  const cnt = policies.filter((p) => p.regionGrade === f.id).length;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setRegionFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg font-semibold ${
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

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (showPolicyAddForm) {
                      setShowPolicyAddForm(false);
                      setEditingPolicyId(null);
                      setPolicyForm(EMPTY_POLICY);
                    } else {
                      setShowPolicyAddForm(true);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold bg-blue-700 text-white hover:bg-blue-800"
                >
                  {showPolicyAddForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  {showPolicyAddForm ? '입력 닫기' : '기준 추가'}
                </button>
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold border border-slate-300 text-slate-600 hover:bg-slate-50"
                >
                  <RotateCcw className="w-3 h-3" /> 기본값 복원
                </button>
              </div>
            </div>

            {/* 기준표 추가 / 수정 폼 (버튼 눌렀을 때만 열림) */}
            {showPolicyAddForm && (
              <form onSubmit={handleSubmitPolicy} className="bg-slate-50 rounded-xl border border-slate-200 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-800">
                    {editingPolicyId ? '직급별 기준 수정' : '직급별 경비·제수당 기준 추가'}
                  </h3>
                  {editingPolicyId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPolicyId(null);
                        setPolicyForm(EMPTY_POLICY);
                        setShowPolicyAddForm(false);
                      }}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
                    >
                      <X className="w-3.5 h-3.5" /> 취소
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">직급 *</label>
                    <input
                      required
                      list="policy-rank-list"
                      value={policyForm.rank}
                      onChange={(e) => setPolicyForm({ ...policyForm, rank: e.target.value })}
                      placeholder="예: 부장, 이사"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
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
                      <option value="USD">USD ($)</option>
                      <option value="EUR">EUR (€)</option>
                      <option value="JPY">JPY (¥)</option>
                      <option value="CNY">CNY (¥)</option>
                      <option value="NOK">NOK (kr)</option>
                      <option value="KRW">KRW (원)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">제수당 (1일 정액)</label>
                    <input
                      type="number"
                      value={policyForm.dailyAllowance}
                      onChange={(e) => setPolicyForm({ ...policyForm, dailyAllowance: Number(e.target.value) || 0 })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">식비 (1일, 0=무제한)</label>
                    <input
                      type="number"
                      value={policyForm.mealAllowance}
                      onChange={(e) => setPolicyForm({ ...policyForm, mealAllowance: Number(e.target.value) || 0 })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">식비 방식</label>
                    <select
                      value={policyForm.mealType || 'cap'}
                      onChange={(e) => setPolicyForm({ ...policyForm, mealType: e.target.value as 'cap' | 'fixed' })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="cap">한도 내 실비</option>
                      <option value="fixed">정액 지급</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">숙박비 (1박, 0=무제한)</label>
                    <input
                      type="number"
                      value={policyForm.lodgingAllowance}
                      onChange={(e) => setPolicyForm({ ...policyForm, lodgingAllowance: Number(e.target.value) || 0 })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">숙박비 방식</label>
                    <select
                      value={policyForm.lodgingType}
                      onChange={(e) => setPolicyForm({ ...policyForm, lodgingType: e.target.value as 'cap' | 'fixed' })}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="cap">한도 내 실비</option>
                      <option value="fixed">정액 지급</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <input
                    value={policyForm.notes}
                    onChange={(e) => setPolicyForm({ ...policyForm, notes: e.target.value })}
                    placeholder="비고 (예: 항공 E-class 실비)"
                    className="sm:col-span-2 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1 px-4 py-1.5 font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {editingPolicyId ? '기준 수정 저장' : '기준 추가'}
                  </button>
                </div>
              </form>
            )}

            {/* 전 직급 기준표 */}
            <div className="rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2">직급</th>
                    <th className="px-3 py-2">제수당(1일)</th>
                    <th className="px-3 py-2">숙박(1박)</th>
                    <th className="px-3 py-2">식비(1일)</th>
                    <th className="px-3 py-2 text-right">관리</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPolicies.map((p) => {
                    const isMyRank = activeMyRank === p.rank;
                    return (
                      <tr
                        key={p.id}
                        className={
                          editingPolicyId === p.id
                            ? 'bg-blue-50/70'
                            : isMyRank
                              ? 'bg-indigo-50/50 hover:bg-indigo-50/80'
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
                        <td className="px-3 py-2 font-bold text-indigo-900 whitespace-nowrap">
                          {p.dailyAllowance > 0 ? formatCurrency(p.dailyAllowance, p.currency) : '-'}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {p.lodgingAllowance > 0
                            ? `${formatCurrency(p.lodgingAllowance, p.currency)} (${p.lodgingType === 'cap' ? '한도' : '정액'})`
                            : '실비(무제한)'}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {p.mealAllowance > 0
                            ? `${formatCurrency(p.mealAllowance, p.currency)} (${(p.mealType || 'cap') === 'cap' ? '한도' : '정액'})`
                            : '실비(무제한)'}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => startEditPolicy(p)}
                            className="p-1 text-slate-400 hover:text-blue-700 mr-1"
                            title="기준 수정"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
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
        )}
      </section>
    </div>
  );
};
