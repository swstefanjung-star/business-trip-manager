import { MeetingMinute, TripBundle, TripMember } from '../types/trip';
import { formatKrw } from './format';

/**
 * 유료 LLM API 대신 사용자가 쓰는 무료 AI 채팅(Gemini/ChatGPT 등)에
 * 바로 붙여넣어 요약·보고서 다듬기를 할 수 있도록 프롬프트를 생성
 */
export function buildMeetingAiPrompt(minute: MeetingMinute, members: TripMember[]): string {
  const internalNames = minute.internalAttendeeIds
    .map((id) => members.find((m) => m.id === id))
    .filter(Boolean)
    .map((m) => `${m!.nameKr} ${m!.rank}`.trim())
    .join(', ');

  return [
    '아래 출장 회의 기록을 바탕으로 임원 보고용 회의록(핵심 논의, 결정 사항, 담당자별 후속 조치 표)으로 간결하게 정리해 줘.',
    '',
    `- 회의명: ${minute.title}`,
    `- 일시/장소: ${minute.date} ${minute.startTime} / ${minute.location || '미기재'}`,
    `- 내부 참석자: ${internalNames || '미기재'}`,
    `- 외부 참석자: ${minute.externalAttendees || '미기재'}`,
    `- 안건: ${minute.agenda || '미기재'}`,
    '',
    '[논의 메모]',
    minute.discussion || '(없음)',
    '',
    '[음성 받아쓰기 원문]',
    minute.transcript || '(없음)',
    '',
    '[기존 결정 사항]',
    minute.decisions || '(없음)',
  ].join('\n');
}

export function buildTripReportAiPrompt(bundle: TripBundle): string {
  const corpSum = bundle.expenses
    .filter((e) => e.settlementType === 'corporate_card')
    .reduce((s, e) => s + e.amountKrw, 0);
  const personalSum = bundle.expenses
    .filter((e) => e.settlementType === 'personal_card' || e.settlementType === 'personal_cash')
    .reduce((s, e) => s + e.amountKrw, 0);
  const allowanceSum = bundle.allowances.reduce((s, a) => s + a.totalKrw, 0);

  const memberText = bundle.members
    .map((m) => `${m.nameKr} (${m.department} ${m.rank})`)
    .join(', ');

  const schedulesText = bundle.schedules
    .map((s) => `- ${s.date} ${s.startTime}~${s.endTime} | ${s.title} (${s.location || ''})`)
    .join('\n');

  const meetingsText = bundle.meetingMinutes
    .map(
      (m) =>
        `### ${m.title} (${m.date})\n- 결정사항: ${m.decisions || '없음'}\n- 후속조치: ${
          m.actionItems.map((a) => `${a.text}(${a.assignee || '미정'}, ~${a.dueDate || '미정'})`).join('; ') || '없음'
        }`
    )
    .join('\n\n');

  return [
    '아래 출장 데이터를 바탕으로 회사 제출용 [출장결과보고서] 초안을 명확하고 간결한 비즈니스 문체로 작성해 줘.',
    '',
    `[출장 기본정보]`,
    `- 출장명: ${bundle.trip.title}`,
    `- 기간: ${bundle.trip.startDate} ~ ${bundle.trip.endDate}`,
    `- 방문지/기관: ${bundle.trip.destinationCountry} ${bundle.trip.destinationCity} / ${bundle.trip.organization}`,
    `- 출장자(${bundle.members.length}명): ${memberText}`,
    `- 목적: ${bundle.trip.purpose}`,
    '',
    `[경비 집행 요약]`,
    `- 법인카드 정산분: ${formatKrw(corpSum)}`,
    `- 개인카드·현금 실비: ${formatKrw(personalSum)}`,
    `- 직급별 제수당: ${formatKrw(allowanceSum)}`,
    `- 총 출장 경비: ${formatKrw(corpSum + personalSum + allowanceSum)}`,
    '',
    `[일자별 수행 일정]`,
    schedulesText || '(없음)',
    '',
    `[회의별 핵심 결과]`,
    meetingsText || '(없음)',
  ].join('\n');
}
