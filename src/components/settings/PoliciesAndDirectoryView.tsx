import React, { useState } from 'react';
import { BookUser, Coins, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { AllowancePolicy, MemberDirectoryEntry, REGION_GRADE_LABELS, RegionGrade } from '../../types/trip';
import { formatCurrency, uid } from '../../utils/format';

interface Props {
  policies: AllowancePolicy[];
  directory: MemberDirectoryEntry[];
  onSavePolicy: (p: AllowancePolicy) => Promise<void>;
  onDeletePolicy: (id: string) => Promise<void>;
  onSaveDirectory: (entry: MemberDirectoryEntry) => Promise<void>;
  onDeleteDirectory: (id: string) => Promise<void>;
}

const EMPTY_POLICY: Omit<AllowancePolicy, 'id'> = {
  rank: '과장/선임',
  regionGrade: 'domestic',
  currency: 'KRW',
  dailyAllowance: 25000,
  mealAllowance: 25000,
  lodgingAllowance: 90000,
  lodgingType: 'cap',
  prepAllowance: 0,
  notes: '',
};

const EMPTY_MEMBER: Omit<MemberDirectoryEntry, 'id'> = {
  nameKr: '',
  nameEn: '',
  department: '',
  rank: '과장/선임',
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
  onSaveDirectory,
  onDeleteDirectory,
}) => {
  const [subTab, setSubTab] = useState<'policies' | 'directory'>('policies');

  const [editingPolicyId, setEditingPolicyId] = useState<string | null>(null);
  const [policyForm, setPolicyForm] = useState<Omit<AllowancePolicy, 'id'>>(EMPTY_POLICY);

  const [editingDirId, setEditingDirId] = useState<string | null>(null);
  const [memberForm, setMemberForm] = useState<Omit<MemberDirectoryEntry, 'id'>>(EMPTY_MEMBER);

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

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">회사 기준표 · 출장자 주소록</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          회사 여비규정(직급별·지역등급별 제수당 단가)과 자주 동행하는 출장자 명단을 추가·수정하면 모든 출장에 자동 반영됩니다.
        </p>
      </div>

      <div className="flex gap-2">
        <button
          onClick={() => setSubTab('policies')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold ${
            subTab === 'policies' ? 'bg-blue-700 text-white' : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          <Coins className="w-4 h-4" />
          직급별 제수당 기준표 ({policies.length})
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
          <form onSubmit={handleSubmitPolicy} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800">
                {editingPolicyId ? '직급별 제수당 기준 수정 중' : '직급별 제수당 기준 추가'}
              </h3>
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
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">직급 *</label>
                <input
                  required
                  value={policyForm.rank}
                  onChange={(e) => setPolicyForm({ ...policyForm, rank: e.target.value })}
                  placeholder="예: 차장/책임"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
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
                  <option value="KRW">KRW</option>
                  <option value="USD">USD</option>
                  <option value="JPY">JPY</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">숙박비 적용방식</label>
                <select
                  value={policyForm.lodgingType}
                  onChange={(e) => setPolicyForm({ ...policyForm, lodgingType: e.target.value as 'cap' | 'fixed' })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="cap">실비 정산 (1박 상한)</option>
                  <option value="fixed">정액 수당 지급 (1박당)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">일비 (1일)</label>
                <input
                  type="number"
                  value={policyForm.dailyAllowance}
                  onChange={(e) => setPolicyForm({ ...policyForm, dailyAllowance: Number(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">식비 (1일)</label>
                <input
                  type="number"
                  value={policyForm.mealAllowance}
                  onChange={(e) => setPolicyForm({ ...policyForm, mealAllowance: Number(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">숙박비 (1박)</label>
                <input
                  type="number"
                  value={policyForm.lodgingAllowance}
                  onChange={(e) => setPolicyForm({ ...policyForm, lodgingAllowance: Number(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">준비금 (회당)</label>
                <input
                  type="number"
                  value={policyForm.prepAllowance}
                  onChange={(e) => setPolicyForm({ ...policyForm, prepAllowance: Number(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={policyForm.notes}
                onChange={(e) => setPolicyForm({ ...policyForm, notes: e.target.value })}
                placeholder="비고 / 사내 규정 메모"
                className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 px-4 py-1.5 text-xs font-semibold rounded-lg bg-blue-700 text-white hover:bg-blue-800"
              >
                {editingPolicyId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                {editingPolicyId ? '기준 수정 저장' : '기준 추가'}
              </button>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2.5">직급</th>
                  <th className="px-3 py-2.5">지역 등급</th>
                  <th className="px-3 py-2.5">일비(1일)</th>
                  <th className="px-3 py-2.5">식비(1일)</th>
                  <th className="px-3 py-2.5">숙박비(1박)</th>
                  <th className="px-3 py-2.5">준비금</th>
                  <th className="px-3 py-2.5">비고</th>
                  <th className="px-3 py-2.5 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {policies.map((p) => (
                  <tr key={p.id} className={editingPolicyId === p.id ? 'bg-blue-50/70' : 'hover:bg-slate-50'}>
                    <td className="px-3 py-2 font-semibold text-slate-900">{p.rank}</td>
                    <td className="px-3 py-2">{REGION_GRADE_LABELS[p.regionGrade]}</td>
                    <td className="px-3 py-2">{formatCurrency(p.dailyAllowance, p.currency)}</td>
                    <td className="px-3 py-2">{formatCurrency(p.mealAllowance, p.currency)}</td>
                    <td className="px-3 py-2">
                      {formatCurrency(p.lodgingAllowance, p.currency)}{' '}
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {p.lodgingType === 'cap' ? '실비한도' : '정액지급'}
                      </span>
                    </td>
                    <td className="px-3 py-2">{formatCurrency(p.prepAllowance, p.currency)}</td>
                    <td className="px-3 py-2 text-slate-500">{p.notes}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <button
                        onClick={() => startEditPolicy(p)}
                        className="p-1 text-slate-400 hover:text-blue-700 mr-1"
                        title="수정"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => void onDeletePolicy(p.id)}
                        className="p-1 text-slate-400 hover:text-red-600"
                        title="삭제"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <form onSubmit={handleSubmitMember} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800">
                {editingDirId ? '주소록 인원 수정 중' : '사내 출장자 주소록 등록'}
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
              <input
                placeholder="직급 (제수당 매칭)"
                value={memberForm.rank}
                onChange={(e) => setMemberForm({ ...memberForm, rank: e.target.value })}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg"
              />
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
                    <td className="px-3 py-2">{d.rank}</td>
                    <td className="px-3 py-2">{d.phone}</td>
                    <td className="px-3 py-2">{d.email}</td>
                    <td className="px-3 py-2 text-slate-500">{d.emergencyContact}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <button
                        onClick={() => startEditMember(d)}
                        className="p-1 text-slate-400 hover:text-blue-700 mr-1"
                        title="수정"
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
