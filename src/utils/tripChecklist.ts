import { TripBundle, TripChecklistPhase } from '../types/trip';
import { calcTripDaysNights, checkPassportExpiryWarning, formatKrw } from './format';
import { JumpTarget } from './tripCompleteness';

export type ChecklistItemStatus = 'done' | 'warning' | 'pending' | 'skipped';

export interface EvaluatedChecklistItem {
  id: string;
  phase: TripChecklistPhase;
  label: string;
  description: string;
  /** 데이터(항공권·호텔·보고서 등)에 의해 자동으로 완성 판정되는 항목인지 여부 */
  autoLinked: boolean;
  /** 현재 데이터 기준으로 자동 완성되었는지 */
  autoCompleted: boolean;
  /** 최종 표시 상태 */
  status: ChecklistItemStatus;
  /** 자동 판정 또는 상태 근거 텍스트 (예: "항공권 2구간 · KE2071, KE2072") */
  evidence: string;
  /** 수동 오버라이드 여부 */
  manualOverride?: 'done' | 'skipped';
  /** 바로가기 대상 탭 */
  target?: JumpTarget;
  /** 토글 시 trip의 기본 boolean 필드를 직접 바꿀 수 있는 연동 키 */
  tripBoolField?: 'corpSubmitted' | 'personalSubmitted' | 'paymentCompleted';
  /** 토글 시 settlementMeta의 boolean 필드를 직접 바꿀 수 있는 연동 키 */
  metaBoolField?: 'corpCardPickedUp';
}

export interface PhaseChecklistSummary {
  items: EvaluatedChecklistItem[];
  completedCount: number;
  totalCount: number; // skipped 제외
  percent: number;
}

export interface FullTripChecklistEvaluation {
  pre: PhaseChecklistSummary;
  post: PhaseChecklistSummary;
}

function summarizePhase(
  items: EvaluatedChecklistItem[],
  customCheckedCount: number,
  customTotalCount: number
): PhaseChecklistSummary {
  const active = items.filter((i) => i.status !== 'skipped');
  const autoDone = active.filter((i) => i.status === 'done').length;
  const completedCount = autoDone + customCheckedCount;
  const totalCount = active.length + customTotalCount;
  return {
    items,
    completedCount,
    totalCount,
    percent: totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 100,
  };
}

/**
 * 출장 전 / 출장 후 체크리스트를 실시간 데이터(TripBundle)와 연동해 자동 판정합니다.
 * AI나 Gmail 수집함, 사용자가 등록·정리한 항목(항공권, 호텔확약서, 제수당 등)은 자동으로 '완성' 표기됩니다.
 */
export function evaluateTripChecklists(bundle: TripBundle): FullTripChecklistEvaluation {
  const isOverseas = bundle.trip.regionGrade !== 'domestic';
  const { nights } = calcTripDaysNights(bundle.trip.startDate, bundle.trip.endDate);
  const meta = bundle.trip.settlementMeta || {};
  const overrides = meta.checklist?.overrides || {};
  const customItems = meta.checklist?.customItems || [];

  const applyOverride = (
    id: string,
    autoCompleted: boolean,
    hasWarning: boolean,
    autoEvidence: string,
    pendingText: string
  ): { status: ChecklistItemStatus; evidence: string; manualOverride?: 'done' | 'skipped' } => {
    const ov = overrides[id];
    if (ov === 'skipped') {
      return { status: 'skipped', evidence: '해당없음으로 제외됨', manualOverride: 'skipped' };
    }
    if (autoCompleted) {
      return { status: 'done', evidence: autoEvidence, manualOverride: ov };
    }
    if (ov === 'done') {
      return { status: 'done', evidence: '수동 완료 체크됨', manualOverride: 'done' };
    }
    if (hasWarning) {
      return { status: 'warning', evidence: autoEvidence || pendingText };
    }
    return { status: 'pending', evidence: pendingText };
  };

  // =========================================================
  // 1. 출장 전 체크리스트 (Pre-Trip)
  // =========================================================
  const preItems: EvaluatedChecklistItem[] = [];

  // 1-1. 출장자 명단 및 직급
  {
    const id = 'pre_members';
    const done = bundle.members.length > 0;
    const names = bundle.members
      .slice(0, 3)
      .map((m) => `${m.nameKr}${m.rank ? `(${m.rank})` : ''}`)
      .join(', ');
    const ev = done
      ? `${bundle.members.length}명 등록 · ${names}${bundle.members.length > 3 ? ` 외 ${bundle.members.length - 3}명` : ''}`
      : '';
    const r = applyOverride(id, done, false, ev, '출장자 인원·직급 미등록');
    preItems.push({
      id,
      phase: 'pre',
      label: '출장자 명단 · 직급 등록',
      description: '출장 인원 및 직급별 제수당 기준 확정',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'application', preTripSub: 'members' },
    });
  }

  // 1-2. 공식 출장신청서 (AD-022)
  {
    const id = 'pre_application';
    const done = bundle.application.status === 'completed';
    const hasDraft = Boolean(bundle.application.purposeDetail?.trim() || bundle.trip.purpose?.trim());
    const ev = done ? 'AD-022 작성 완료' : '';
    const pending = hasDraft ? '임시저장(작성중) · 완료 처리 필요' : '출장신청서 미작성';
    const r = applyOverride(id, done, false, ev, pending);
    preItems.push({
      id,
      phase: 'pre',
      label: '출장신청서 작성 및 결재 (AD-022)',
      description: '신청서 작성 완료 및 결재/인쇄 준비',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'application', preTripSub: 'application' },
    });
  }

  // 1-3. 항공권 / E-Ticket 정리
  {
    const id = 'pre_flights';
    const count = bundle.flights.length;
    const done = count > 0;
    const flightNos = bundle.flights
      .map((f) => f.flightNo)
      .filter(Boolean)
      .slice(0, 4)
      .join(' · ');
    const pnr = bundle.flights.find((f) => f.pnr)?.pnr;
    const ev = done
      ? `${count}구간 정리됨${flightNos ? ` (${flightNos})` : ''}${pnr ? ` · PNR ${pnr}` : ''}`
      : '';
    const r = applyOverride(
      id,
      done,
      false,
      ev,
      isOverseas ? '항공권(E-Ticket) 미등록' : '국내 이동편(항공/KTX 등) 미등록 (해당 없으면 제외 가능)'
    );
    preItems.push({
      id,
      phase: 'pre',
      label: '항공권 / E-Ticket 정리',
      description: '왕복·경유 항공편 일정, 예약번호(PNR), 티켓 정리',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'flights', preTripSub: 'flights' },
    });
  }

  // 1-4. 호텔 예약 확약서 (1박 이상일 때 표시)
  if (nights > 0) {
    const id = 'pre_hotels';
    const hotels = bundle.hotels || [];
    const done = hotels.length > 0;
    const hotelNames = hotels
      .map((h) => h.hotelName)
      .filter(Boolean)
      .slice(0, 2)
      .join(', ');
    const ev = done ? `${hotels.length}건 확약${hotelNames ? ` · ${hotelNames}` : ''}` : '';
    const r = applyOverride(id, done, false, ev, `${nights}박 숙소 예약 확약서 미등록`);
    preItems.push({
      id,
      phase: 'pre',
      label: '호텔 예약 확약서 (바우처)',
      description: '숙소명, 체크인/아웃, 예약번호 및 확약서 첨부',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'hotels' },
    });
  }

  // 1-5. 여권 정보 및 만료일 6개월+ 확인 (해외 출장)
  if (isOverseas) {
    const id = 'pre_passport';
    const count = bundle.passports.length;
    const hasExpiryWarn =
      count > 0 &&
      bundle.passports.some(
        (p) => checkPassportExpiryWarning(p.expiryDate, bundle.trip.startDate).level !== 'ok'
      );
    const done = count > 0 && !hasExpiryWarn;
    const ev = done
      ? `여권 ${count}건 등록 · 유효기간 정상`
      : hasExpiryWarn
        ? '여권 만료 6개월 미만 경고 — 확인 필요'
        : '';
    const r = applyOverride(id, done, hasExpiryWarn, ev, '여권 정보 미등록');
    preItems.push({
      id,
      phase: 'pre',
      label: '여권 정보 · 유효기간(6개월+) 확인',
      description: '출국일 기준 여권 잔여기간 및 사본 등록',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'flights', preTripSub: 'passports' },
    });
  }

  // 1-6. 출장 일정표 정리
  {
    const id = 'pre_schedule';
    const count = bundle.schedules.length;
    const done = count > 0;
    const ev = done ? `일정 ${count}건 등록됨` : '';
    const r = applyOverride(id, done, false, ev, '시간대별 출장 일정 미등록');
    preItems.push({
      id,
      phase: 'pre',
      label: '출장 일정표 · 방문처 정리',
      description: '미팅 시간, 방문 업체, 이동 동선 정리',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'schedule', scheduleSub: 'timeline' },
    });
  }

  // 1-7. 비자·입국서류 및 현지 유의사항 (해외 출장)
  if (isOverseas) {
    const id = 'pre_entry';
    const notes = bundle.entryNotes || [];
    const checkedCount = notes.filter((n) => n.checked).length;
    const done = notes.length > 0 && checkedCount === notes.length;
    const ev = done
      ? `입국·유의사항 ${checkedCount}/${notes.length}건 모두 확인`
      : notes.length > 0
        ? `${checkedCount}/${notes.length}건 확인됨`
        : '';
    const r = applyOverride(id, done, false, ev, ev || '비자·입국 유의사항 확인 필요');
    preItems.push({
      id,
      phase: 'pre',
      label: '비자 · 입국서류 · 현지 유의사항 확인',
      description: '전자여행허가/비자, 세관, 전압, 긴급연락처 점검',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'flights', preTripSub: 'entry' },
    });
  }

  // 1-8. 관련자료(초청장·발표자료·명함) 준비
  {
    const id = 'pre_docs';
    const docCount = (bundle.relatedDocs || []).length;
    const done = docCount > 0;
    const ev = done ? `관련자료 ${docCount}건 첨부됨` : '';
    const r = applyOverride(id, done, false, ev, '초청장·발표자료 등 미첨부 (없으면 수동 체크/제외)');
    preItems.push({
      id,
      phase: 'pre',
      label: '초청장 · 발표자료 · 업무자료 준비',
      description: '미팅 자료, 초청장, 명함, 샘플 등 사전 준비',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'docs' },
    });
  }

  // 1-9. 법인카드 수령 (출장 전 본인 수령 후 체크)
  {
    const id = 'pre_corp_card_pickup';
    const pickedUp = Boolean(meta.corpCardPickedUp);
    const ev = pickedUp
      ? `법인카드 수령 완료${meta.corpCardPickedUpDate ? ` (${meta.corpCardPickedUpDate})` : ''}`
      : '';
    const r = applyOverride(
      id,
      pickedUp,
      false,
      ev,
      '출발 전 법인카드 수령 후 체크하세요 (경비 등록 시 반납 자동 완료)'
    );
    preItems.push({
      id,
      phase: 'pre',
      label: '법인카드 수령',
      description: '회사 법인카드 수령 확인 및 해외결제·한도 점검',
      autoLinked: false,
      autoCompleted: pickedUp,
      ...r,
      metaBoolField: 'corpCardPickedUp',
    });
  }

  // 1-10. 로밍/eSIM · 환전(가지급금) · 어댑터 준비 (수동 체크 항목)
  {
    const id = 'pre_roaming_card';
    const r = applyOverride(
      id,
      false,
      false,
      '',
      isOverseas ? '로밍/eSIM · 환전/가지급금 · 어댑터 준비 확인' : '신분증 · 명함 · 교통편 모바일 발권 확인'
    );
    preItems.push({
      id,
      phase: 'pre',
      label: isOverseas ? '로밍/eSIM · 환전(가지급금) · 어댑터 준비' : '신분증 · 명함 · 준비물 점검',
      description: isOverseas
        ? '해외 로밍 개통, 소액 현금·환전, 멀티어댑터 준비'
        : '신분증, 명함, 노트북 충전기, 이동편 탑승권 확인',
      autoLinked: false,
      autoCompleted: false,
      ...r,
    });
  }

  // =========================================================
  // 2. 출장 후 체크리스트 (Post-Trip)
  // =========================================================
  const postItems: EvaluatedChecklistItem[] = [];

  // 2-1. 회의록 / 미팅 결과 정리
  {
    const id = 'post_meetings';
    const count = bundle.meetingMinutes.length;
    const done = count > 0;
    const ev = done ? `회의록 ${count}건 작성됨` : '';
    const r = applyOverride(id, done, false, ev, '미팅 회의록 미작성');
    postItems.push({
      id,
      phase: 'post',
      label: '회의록 · 미팅 결과 정리',
      description: '주요 협의 사항, 결정사항, 후속 액션아이템 기록',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'report', reportSub: 'meetings' },
    });
  }

  // 2-2. 출장결과보고서 작성 (QHSEI-030: 복귀 후 5일 이내)
  {
    const id = 'post_report';
    const done = bundle.report.status === 'completed';
    const hasSummary = Boolean(bundle.report.summary?.trim());
    const ev = done ? '결과보고서 작성 완료' : '';
    const r = applyOverride(
      id,
      done,
      false,
      ev,
      hasSummary ? '작성중 (완료 처리 필요 · 복귀 후 5일 이내)' : '출장결과보고서 미작성 (복귀 후 5일 이내)'
    );
    postItems.push({
      id,
      phase: 'post',
      label: '출장결과보고서 작성 (복귀 후 5일 이내)',
      description: 'QHSEI-030 기준 출장 결과보고서 작성 및 결재 첨부',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'report', reportSub: 'report' },
    });
  }

  // 2-3. 경비 실비 등록 및 영수증 증빙 첨부 (회사 직접결제 항공권 등 정산 제외 항목은 제외)
  {
    const id = 'post_expenses';
    const settleable = bundle.expenses.filter((e) => e.settlementType !== 'company_direct');
    const expCount = settleable.length;
    const missingReceipts = settleable.filter((e) => e.receiptStatus === 'missing').length;
    const done = expCount > 0 && missingReceipts === 0;
    const hasWarn = expCount > 0 && missingReceipts > 0;
    const totalExpKrw = settleable.reduce((s, e) => s + e.amountKrw, 0);
    const ev = done
      ? `정산 경비 ${expCount}건 · 추정 ${formatKrw(totalExpKrw)} (영수증 확인 완료)`
      : hasWarn
        ? `정산 경비 ${expCount}건 중 영수증 미첨부 ${missingReceipts}건`
        : '';
    const r = applyOverride(id, done, hasWarn, ev, '실비 경비·영수증 미등록');
    postItems.push({
      id,
      phase: 'post',
      label: '실비 경비 등록 · 영수증 증빙 첨부',
      description: '법인카드(현지통화/국내 KRW)·개인카드 영수증 등록 및 사진 첨부 (회사 직접결제 항공권 제외)',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'report', reportSub: 'expenses', expenseSub: 'all' },
    });
  }

  // 2-3.5. 법인카드 반납 (정산 대상 출장경비 등록 시 자동 완성 처리)
  {
    const id = 'post_corp_card_return';
    const settleable = bundle.expenses.filter((e) => e.settlementType !== 'company_direct');
    const expCount = settleable.length;
    const corpCount = settleable.filter((e) => e.settlementType === 'corporate_card').length;
    const done = expCount > 0;
    const ev = done
      ? corpCount > 0
        ? `정산 경비 ${expCount}건(법인카드 ${corpCount}건) 등록됨 → 법인카드 반납 자동 완료`
        : `정산 경비 ${expCount}건 등록됨 → 법인카드 반납 자동 완료`
      : '';
    const r = applyOverride(
      id,
      done,
      false,
      ev,
      meta.corpCardPickedUp
        ? '법인카드 수령 상태 — 출장경비를 등록하면 자동으로 반납 완료 표기됩니다'
        : '출장경비 등록 시 법인카드 반납 자동 완료 (미수령 시 제외 가능)'
    );
    postItems.push({
      id,
      phase: 'post',
      label: '법인카드 반납',
      description: '출장 후 출장경비 등록 시 법인카드 반납으로 자동 처리',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'report', reportSub: 'expenses', expenseSub: 'corp' },
    });
  }

  // 2-4. 직급별 제수당 산정 (QHSEI-030)
  {
    const id = 'post_allowances';
    const count = bundle.allowances.length;
    const totalAllowKrw = bundle.allowances.reduce((s, a) => s + a.totalKrw, 0);
    const done = count > 0;
    const ev = done ? `${count}명 산정됨 · 합계 ${formatKrw(totalAllowKrw)}` : '';
    const r = applyOverride(id, done, false, ev, '직급별 제수당 미산정');
    postItems.push({
      id,
      phase: 'post',
      label: '직급별 제수당 산정 (QHSEI-030)',
      description: '직급·지역등급·복귀일 환율 기준 제수당 산정',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'report', reportSub: 'expenses', expenseSub: 'allowances' },
    });
  }

  // 2-5. 법인카드 증빙 제출
  {
    const id = 'post_corp_submit';
    const corpCount = bundle.expenses.filter((e) => e.settlementType === 'corporate_card').length;
    const done = Boolean(bundle.trip.corpSubmitted);
    const ev = done ? `법인카드 증빙 제출 완료${corpCount > 0 ? ` (${corpCount}건)` : ''}` : '';
    const r = applyOverride(
      id,
      done,
      false,
      ev,
      corpCount > 0 ? `법인카드 ${corpCount}건 증빙 제출 대기` : '법인카드 사용 시 증빙 제출 체크 (미사용 시 제외 가능)'
    );
    postItems.push({
      id,
      phase: 'post',
      label: '법인카드 증빙 제출',
      description: '법인카드 사용내역 확인 및 영수증 제출 완료',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'report', reportSub: 'expenses', expenseSub: 'corp' },
      tripBoolField: 'corpSubmitted',
    });
  }

  // 2-6. ERP 출장경비정산서(hiair) 입력 · 경비 청구
  {
    const id = 'post_erp_submit';
    const hasSlip = Boolean(meta.erp?.slipNo?.trim());
    const done = Boolean(bundle.trip.personalSubmitted) || hasSlip;
    const ev = hasSlip
      ? `ERP 전표번호 ${meta.erp?.slipNo} 등록 · 청구 완료`
      : done
        ? '개인 실비·제수당 청구 완료'
        : '';
    const r = applyOverride(id, done, false, ev, 'ERP 출장경비정산서(hiair) 입력 및 청구 대기');
    postItems.push({
      id,
      phase: 'post',
      label: 'ERP 출장경비정산서(hiair) 입력 · 청구',
      description: 'ERP 정산서 입력, 세부내역 등록, AD-023 결재 상신',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'report', reportSub: 'expenses', expenseSub: 'erp' },
      tripBoolField: 'personalSubmitted',
    });
  }

  // 2-7. 회사 경비 지급(입금) 수령 확인
  {
    const id = 'post_payment';
    const done = Boolean(bundle.trip.paymentCompleted) || Boolean(meta.companyReceived);
    const payDate = bundle.trip.paymentDate || meta.companyReceivedDate || '';
    const payAmt = bundle.trip.paymentAmountKrw || meta.companyReceivedAmountKrw || 0;
    const ev = done
      ? `지급 수령 완료${payDate ? ` (${payDate})` : ''}${payAmt > 0 ? ` · ${formatKrw(payAmt)}` : ''}`
      : '';
    const r = applyOverride(id, done, false, ev, '회사 경비 입금(지급) 대기중');
    postItems.push({
      id,
      phase: 'post',
      label: '회사 경비 지급(입금) 수령 확인',
      description: '개인 실비·제수당(또는 대표 일괄 수령액) 입금 확인',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: {
        mainTab: 'report',
        reportSub: 'expenses',
        expenseSub: meta.payoutMode === 'consolidated' ? 'consolidated' : 'all',
      },
      tripBoolField: 'paymentCompleted',
    });
  }

  // 2-8. 동행자 경비 배분 완료 (다수 출장 + 대표 일괄 수령 모드일 때만 표시)
  if (meta.payoutMode === 'consolidated' && bundle.members.length > 1) {
    const id = 'post_distribution';
    const defaultLeader = bundle.members.find((m) => m.role === 'leader') || bundle.members[0];
    const repId = meta.representativeMemberId || defaultLeader?.id;
    const companions = bundle.members.filter((m) => m.id !== repId);
    const distMap = meta.distributions || {};
    const doneCount = companions.filter((m) => Boolean(distMap[m.id]?.distributed)).length;
    const done = companions.length > 0 && doneCount === companions.length;
    const ev = done
      ? `동행자 ${companions.length}명 전원 배분 완료`
      : `동행자 배분 ${doneCount}/${companions.length}명 완료`;
    const r = applyOverride(id, done, false, ev, ev);
    postItems.push({
      id,
      phase: 'post',
      label: '동행자 경비 배분 완료 (대표 일괄 수령)',
      description: '회사에서 일괄 수령한 경비를 출장자별로 이체/전달',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'report', reportSub: 'expenses', expenseSub: 'consolidated' },
    });
  }

  // 2-9. PC 로컬 아카이브 이관
  {
    const id = 'post_archive';
    const done = bundle.trip.status === 'archived' || Boolean(bundle.trip.archivedAt);
    const ev = done
      ? `PC 이관 완료${bundle.trip.archivedAt ? ` (${bundle.trip.archivedAt.slice(0, 10)})` : ''}`
      : '';
    const r = applyOverride(id, done, false, ev, '지급 완료 후 PC 아카이브 백업 권장');
    postItems.push({
      id,
      phase: 'post',
      label: 'PC 로컬 아카이브 이관 · 클라우드 정리',
      description: '정산 완료 출장자료 ZIP 백업 및 무료 클라우드 용량 확보',
      autoLinked: true,
      autoCompleted: done,
      ...r,
      target: { mainTab: 'docs' },
    });
  }

  const preCustom = customItems.filter((c) => c.phase === 'pre');
  const postCustom = customItems.filter((c) => c.phase === 'post');

  return {
    pre: summarizePhase(
      preItems,
      preCustom.filter((c) => c.checked).length,
      preCustom.length
    ),
    post: summarizePhase(
      postItems,
      postCustom.filter((c) => c.checked).length,
      postCustom.length
    ),
  };
}
