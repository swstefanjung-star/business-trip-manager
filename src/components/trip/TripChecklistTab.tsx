import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  PlaneTakeoff,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  CustomChecklistItem,
  TripBundle,
  TripChecklistMeta,
  TripChecklistPhase,
} from '../../types/trip';
import { uid } from '../../utils/format';
import {
  EvaluatedChecklistItem,
  PhaseChecklistSummary,
  evaluateTripChecklists,
} from '../../utils/tripChecklist';
import { JumpTarget } from '../../utils/tripCompleteness';

interface Props {
  bundle: TripBundle;
  onChangeBundle: (next: TripBundle) => Promise<void>;
  onJump: (target: JumpTarget) => void;
}

export const TripChecklistTab: React.FC<Props> = ({ bundle, onChangeBundle, onJump }) => {
  const [phaseView, setPhaseView] = useState<'both' | 'pre' | 'post'>(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      return bundle.trip.status === 'preparing' || bundle.trip.status === 'in_progress' ? 'pre' : 'post';
    }
    return 'both';
  });
  const [newPreText, setNewPreText] = useState('');
  const [newPostText, setNewPostText] = useState('');

  const evaluation = evaluateTripChecklists(bundle);
  const checklistMeta: TripChecklistMeta = bundle.trip.settlementMeta?.checklist || {};
  const overrides = checklistMeta.overrides || {};
  const customItems = checklistMeta.customItems || [];

  const updateChecklistMeta = async (patch: Partial<TripChecklistMeta>) => {
    await onChangeBundle({
      ...bundle,
      trip: {
        ...bundle.trip,
        settlementMeta: {
          ...(bundle.trip.settlementMeta || {}),
          checklist: {
            ...checklistMeta,
            ...patch,
          },
        },
      },
    });
  };

  const handleToggleItem = async (item: EvaluatedChecklistItem) => {
    // 0. settlementMeta boolean 필드 직접 연동 (예: 법인카드 수령)
    if (item.metaBoolField === 'corpCardPickedUp') {
      const prevMeta = bundle.trip.settlementMeta || {};
      const nextVal = !Boolean(prevMeta.corpCardPickedUp);
      const nextOverrides = { ...overrides };
      delete nextOverrides[item.id];
      await onChangeBundle({
        ...bundle,
        trip: {
          ...bundle.trip,
          settlementMeta: {
            ...prevMeta,
            corpCardPickedUp: nextVal,
            corpCardPickedUpDate: nextVal ? new Date().toISOString().slice(0, 10) : '',
            checklist: {
              ...checklistMeta,
              overrides: nextOverrides,
            },
          },
        },
      });
      return;
    }

    // 1. trip의 기본 boolean 필드와 직접 연동된 항목 (법인카드 제출 / 개인 청구 / 지급 완료)
    if (item.tripBoolField) {
      const currentVal = Boolean(bundle.trip[item.tripBoolField]);
      const nextVal = !currentVal;
      const nextOverrides = { ...overrides };
      delete nextOverrides[item.id];

      const tripPatch: Partial<TripBundle['trip']> = {
        [item.tripBoolField]: nextVal,
      };
      if (item.tripBoolField === 'paymentCompleted') {
        tripPatch.paymentDate = nextVal ? bundle.trip.paymentDate || new Date().toISOString().slice(0, 10) : '';
        if (nextVal && bundle.trip.status !== 'archived') {
          tripPatch.status = 'paid_ready_archive';
        }
      }

      await onChangeBundle({
        ...bundle,
        trip: {
          ...bundle.trip,
          ...tripPatch,
          settlementMeta: {
            ...(bundle.trip.settlementMeta || {}),
            checklist: {
              ...checklistMeta,
              overrides: nextOverrides,
            },
          },
        },
      });
      return;
    }

    // 2. 이미 실제 데이터로 자동 완성된 항목은 제외된 상태만 복원 가능
    if (item.autoCompleted) {
      if (overrides[item.id] === 'skipped') {
        const nextOverrides = { ...overrides };
        delete nextOverrides[item.id];
        await updateChecklistMeta({ overrides: nextOverrides });
      }
      return;
    }

    // 3. 수동 체크 토글
    const nextOverrides = { ...overrides };
    if (nextOverrides[item.id] === 'done') {
      delete nextOverrides[item.id];
    } else {
      nextOverrides[item.id] = 'done';
    }
    await updateChecklistMeta({ overrides: nextOverrides });
  };

  const handleToggleSkip = async (item: EvaluatedChecklistItem) => {
    const nextOverrides = { ...overrides };
    if (nextOverrides[item.id] === 'skipped') {
      delete nextOverrides[item.id];
    } else {
      nextOverrides[item.id] = 'skipped';
    }
    await updateChecklistMeta({ overrides: nextOverrides });
  };

  const handleAddCustom = async (phase: TripChecklistPhase, e: React.FormEvent) => {
    e.preventDefault();
    const text = (phase === 'pre' ? newPreText : newPostText).trim();
    if (!text) return;

    const newItem: CustomChecklistItem = {
      id: `chk-${uid()}`,
      phase,
      label: text,
      checked: false,
    };
    await updateChecklistMeta({
      customItems: [...customItems, newItem],
    });
    if (phase === 'pre') setNewPreText('');
    else setNewPostText('');
  };

  const handleToggleCustom = async (id: string) => {
    await updateChecklistMeta({
      customItems: customItems.map((c) =>
        c.id === id
          ? {
              ...c,
              checked: !c.checked,
              checkedAt: !c.checked ? new Date().toISOString().slice(0, 10) : undefined,
            }
          : c
      ),
    });
  };

  const handleDeleteCustom = async (id: string) => {
    await updateChecklistMeta({
      customItems: customItems.filter((c) => c.id !== id),
    });
  };

  const renderPhaseCard = (
    phase: TripChecklistPhase,
    summary: PhaseChecklistSummary,
    title: string,
    subtitle: string,
    accent: 'blue' | 'emerald'
  ) => {
    const phaseCustoms = customItems.filter((c) => c.phase === phase);
    const inputValue = phase === 'pre' ? newPreText : newPostText;
    const setInputValue = phase === 'pre' ? setNewPreText : setNewPostText;

    const barColor =
      summary.percent === 100
        ? 'bg-emerald-600'
        : accent === 'blue'
          ? 'bg-blue-600'
          : 'bg-indigo-600';

    const headerBg =
      accent === 'blue'
        ? 'bg-blue-50/70 border-b border-blue-100'
        : 'bg-indigo-50/70 border-b border-indigo-100';

    const badgeDoneCount = summary.completedCount;
    const badgeTotalCount = summary.totalCount;

    return (
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs flex flex-col">
        {/* 카드 헤더 + 진행률 바 */}
        <div className={`px-4 py-3.5 ${headerBg}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                {phase === 'pre' ? (
                  <PlaneTakeoff className="w-4 h-4 text-blue-700" />
                ) : (
                  <ClipboardCheck className="w-4 h-4 text-indigo-700" />
                )}
                {title}
              </h2>
              <p className="text-[11px] text-slate-600 mt-0.5">{subtitle}</p>
            </div>
            <div className="text-right shrink-0">
              <div
                className={`text-sm font-extrabold ${
                  summary.percent === 100 ? 'text-emerald-700' : 'text-slate-900'
                }`}
              >
                {badgeDoneCount} / {badgeTotalCount} 완성 ({summary.percent}%)
              </div>
              <div className="text-[10px] text-slate-500">
                {summary.percent === 100 ? '모든 항목 완료' : `남은 항목 ${Math.max(0, badgeTotalCount - badgeDoneCount)}건`}
              </div>
            </div>
          </div>
          <div className="mt-2.5 h-2 bg-white/90 rounded-full overflow-hidden border border-slate-200/70">
            <div
              className={`h-full rounded-full transition-all duration-300 ${barColor}`}
              style={{ width: `${summary.percent}%` }}
            />
          </div>
        </div>

        {/* 체크리스트 항목 목록 */}
        <div className="divide-y divide-slate-100 flex-1">
          {summary.items.map((item) => {
            const isDone = item.status === 'done';
            const isWarning = item.status === 'warning';
            const isSkipped = item.status === 'skipped';
            const isAutoDone = item.autoCompleted && !isSkipped;

            return (
              <div
                key={item.id}
                className={`px-4 py-3 flex items-start gap-3 transition ${
                  isDone
                    ? 'bg-emerald-50/30'
                    : isWarning
                      ? 'bg-amber-50/40'
                      : isSkipped
                        ? 'bg-slate-50/70 opacity-65'
                        : 'hover:bg-slate-50/60'
                }`}
              >
                {/* 좌측 완료/체크 버튼 */}
                <button
                  type="button"
                  onClick={() => void handleToggleItem(item)}
                  disabled={isAutoDone && !item.tripBoolField && !item.metaBoolField}
                  title={
                    isAutoDone && !item.tripBoolField && !item.metaBoolField
                      ? '정리된 데이터와 자동 연동되어 완성 표기됩니다.'
                      : '클릭하여 완료 상태 전환'
                  }
                  className={`mt-0.5 shrink-0 ${
                    isAutoDone && !item.tripBoolField && !item.metaBoolField ? 'cursor-default' : 'cursor-pointer'
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  ) : isWarning ? (
                    <AlertTriangle className="w-5 h-5 text-amber-600" />
                  ) : isSkipped ? (
                    <XCircle className="w-5 h-5 text-slate-400" />
                  ) : (
                    <Circle className="w-5 h-5 text-slate-300 hover:text-blue-600" />
                  )}
                </button>

                {/* 중앙 제목 + 상태 뱃지 + 근거 */}
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`text-xs font-bold ${
                        isSkipped
                          ? 'line-through text-slate-400'
                          : isDone
                            ? 'text-slate-900'
                            : 'text-slate-800'
                      }`}
                    >
                      {item.label}
                    </span>

                    {isDone && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                        완성
                      </span>
                    )}
                    {isAutoDone && item.autoLinked && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                        <Sparkles className="w-2.5 h-2.5" /> 자동연동
                      </span>
                    )}
                    {isWarning && (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900">
                        확인필요
                      </span>
                    )}
                    {item.status === 'pending' && (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600">
                        미완료
                      </span>
                    )}
                    {isSkipped && (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 text-slate-600">
                        해당없음
                      </span>
                    )}
                  </div>

                  <div
                    className={`text-[11px] mt-0.5 ${
                      isDone
                        ? 'text-emerald-800 font-medium'
                        : isWarning
                          ? 'text-amber-800 font-semibold'
                          : 'text-slate-500'
                    }`}
                  >
                    {item.evidence || item.description}
                  </div>
                </div>

                {/* 우측 바로가기 / 제외 버튼 */}
                <div className="flex items-center gap-1 shrink-0">
                  {item.target && !isSkipped && (
                    <button
                      type="button"
                      onClick={() => onJump(item.target!)}
                      className={`inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-[11px] font-semibold transition ${
                        isDone
                          ? 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                          : 'bg-blue-50 border border-blue-200 text-blue-800 hover:bg-blue-100'
                      }`}
                    >
                      {isDone ? '보기' : '입력'}
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                  {!isAutoDone && (
                    <button
                      type="button"
                      onClick={() => void handleToggleSkip(item)}
                      className="px-1.5 py-1 rounded-md text-[10px] font-medium text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                      title={isSkipped ? '체크리스트에 다시 포함' : '이번 출장에 해당 없으면 제외'}
                    >
                      {isSkipped ? <RotateCcw className="w-3.5 h-3.5" /> : '제외'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* 사용자 직접 추가 항목 */}
          {phaseCustoms.map((c) => (
            <div
              key={c.id}
              className={`px-4 py-2.5 flex items-center gap-3 ${
                c.checked ? 'bg-emerald-50/30' : 'hover:bg-slate-50/60'
              }`}
            >
              <button
                type="button"
                onClick={() => void handleToggleCustom(c.id)}
                className="shrink-0 cursor-pointer"
              >
                {c.checked ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                ) : (
                  <Circle className="w-5 h-5 text-slate-300 hover:text-blue-600" />
                )}
              </button>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`text-xs font-semibold ${
                      c.checked ? 'line-through text-slate-500' : 'text-slate-800'
                    }`}
                  >
                    {c.label}
                  </span>
                  {c.checked && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                      완성
                    </span>
                  )}
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-500">
                    직접추가
                  </span>
                </div>
                {c.checkedAt && (
                  <div className="text-[10px] text-emerald-700 mt-0.5">완료일: {c.checkedAt}</div>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleDeleteCustom(c.id)}
                className="p-1 text-slate-400 hover:text-red-600 rounded"
                title="항목 삭제"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        {/* 직접 항목 추가 입력줄 */}
        <form
          onSubmit={(e) => void handleAddCustom(phase, e)}
          className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center gap-2"
        >
          <input
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={
              phase === 'pre'
                ? '+ 출장 전 할 일 추가 (예: 거래처 선물, 샘플 통관서류)'
                : '+ 출장 후 할 일 추가 (예: 거래처 감사 메일, 시료 반납)'
            }
            className="flex-1 min-w-0 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={!inputValue.trim()}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> 추가
          </button>
        </form>
      </div>
    );
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* 상단 안내 + 출장 전/후 요약 바 */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 sm:p-4 space-y-2.5 sm:space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-blue-700" />
              출장 전 · 후 자동 연동 체크리스트
            </h2>
            <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
              이메일·AI·앱에서 정리된 정보(항공권, 호텔확약서, 여권, 일정, 제수당, 영수증, 보고서, ERP 전표 등)는{' '}
              <strong className="text-emerald-700">자동으로 &apos;완성&apos; 표기</strong>됩니다.
            </p>
          </div>
          <div className="grid grid-cols-3 sm:flex items-center gap-1.5 text-xs">
            {[
              { id: 'pre', label: `출장 전 (${evaluation.pre.completedCount}/${evaluation.pre.totalCount})` },
              { id: 'post', label: `출장 후 (${evaluation.post.completedCount}/${evaluation.post.totalCount})` },
              { id: 'both', label: '전체 보기' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setPhaseView(f.id as typeof phaseView)}
                className={`px-2 sm:px-3 py-1.5 rounded-lg font-semibold text-center whitespace-nowrap transition ${
                  phaseView === f.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 출장 전 / 출장 후 카드 그리드 */}
      <div className={`grid gap-4 ${phaseView === 'both' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}>
        {(phaseView === 'both' || phaseView === 'pre') &&
          renderPhaseCard(
            'pre',
            evaluation.pre,
            '출장 전 체크리스트',
            '출발 전 신청서·항공권·호텔·여권·일정·준비물 점검',
            'blue'
          )}
        {(phaseView === 'both' || phaseView === 'post') &&
          renderPhaseCard(
            'post',
            evaluation.post,
            '출장 후 체크리스트',
            '복귀 후 회의록·결과보고서(5일 이내)·경비·ERP 정산·지급·이관 점검',
            'emerald'
          )}
      </div>
    </div>
  );
};
