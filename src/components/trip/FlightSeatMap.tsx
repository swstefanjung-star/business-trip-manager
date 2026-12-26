import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, Crosshair, Info, RefreshCw } from 'lucide-react';

export interface CompanionSeatPin {
  seatNo: string;
  label: string;
}

interface Props {
  flightNo?: string;
  seatNo: string;
  aircraftType?: string;
  seatLayout?: string;
  companionSeats?: CompanionSeatPin[];
  checkingAircraft?: boolean;
  onCheckAircraft?: () => void;
}

interface ParsedSeat {
  row: number;
  letter: string;
  raw: string;
}

interface CabinSpec {
  label: string;
  layoutKey: string;
  groups: string[][];
  bizGroups: string[][];
  minRow: number;
  bizEnd: number;
  econStart: number;
  maxRow: number;
  wingStart: number;
  wingEnd: number;
  totalRowsEst: number;
}

function parseSeatCode(raw?: string): ParsedSeat | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  const m = cleaned.match(/^0*(\d{1,2})([A-K])$/);
  if (!m) return null;
  return {
    row: Number(m[1]),
    letter: m[2],
    raw: `${Number(m[1])}${m[2]}`,
  };
}

function buildGroupsFromLayout(layoutKey: string): string[][] | null {
  const norm = layoutKey.trim().replace(/\s+/g, '');
  switch (norm) {
    case '1-2':
      return [['A'], ['C', 'D']];
    case '2-2':
      return [['A', 'B'], ['C', 'D']];
    case '2-3':
      return [['A', 'B'], ['C', 'D', 'E']];
    case '3-3':
      return [['A', 'B', 'C'], ['D', 'E', 'F']];
    case '2-3-2':
      return [['A', 'B'], ['D', 'E', 'F'], ['G', 'H']];
    case '2-4-2':
      return [['A', 'C'], ['D', 'E', 'F', 'G'], ['H', 'K']];
    case '3-3-3':
      return [['A', 'B', 'C'], ['D', 'E', 'F'], ['G', 'H', 'J']];
    case '3-4-3':
      return [['A', 'B', 'C'], ['D', 'E', 'F', 'G'], ['H', 'J', 'K']];
    default:
      return null;
  }
}

function inferCabinSpec(
  aircraftType?: string,
  seatLayout?: string,
  parsedSeats: ParsedSeat[] = []
): CabinSpec | null {
  const ac = (aircraftType || '').trim().toUpperCase();
  const explicitLayout = (seatLayout || '').trim();
  const hasVerifiedInfo = Boolean(ac || (explicitLayout && buildGroupsFromLayout(explicitLayout)));

  if (!hasVerifiedInfo) return null;

  const maxSeatRow = parsedSeats.reduce((acc, s) => Math.max(acc, s.row), 0);
  const isKlm = ac.includes('KLM');

  let layoutKey = '';
  let label = aircraftType?.trim() || '';
  let minRow = 1;
  let bizEnd = 4;
  let econStart = 7;
  let maxRow = 32;
  let wingStart = 12;
  let wingEnd = 22;
  let bizGroups: string[][] = [['A', 'B'], ['E', 'F']];

  if (ac.includes('777') || ac.includes('380')) {
    layoutKey = '3-4-3';
    label = label || 'Boeing 777';
    // 대한항공 B777-300ER 기준: 프레스티지(7~14열), 이코노미(28~59열)
    minRow = 7;
    bizEnd = 14;
    econStart = 28;
    maxRow = Math.max(59, maxSeatRow);
    wingStart = 36;
    wingEnd = 49;
    bizGroups = [['A', 'B'], ['D', 'E'], ['H', 'J']];
  } else if (ac.includes('787') || ac.includes('350')) {
    layoutKey = '3-3-3';
    label = label || (ac.includes('350') ? 'Airbus A350' : 'Boeing 787');
    minRow = 7;
    bizEnd = 12;
    econStart = 28;
    maxRow = Math.max(54, maxSeatRow);
    wingStart = 35;
    wingEnd = 46;
    bizGroups = [['A'], ['D', 'E'], ['J']];
  } else if (ac.includes('330')) {
    layoutKey = '2-4-2';
    label = label || 'Airbus A330';
    minRow = 7;
    bizEnd = 10;
    econStart = 28;
    maxRow = Math.max(52, maxSeatRow);
    wingStart = 34;
    wingEnd = 44;
    bizGroups = [['A', 'B'], ['D', 'E'], ['G', 'H']];
  } else if (ac.includes('767')) {
    layoutKey = '2-3-2';
    label = label || 'Boeing 767';
    minRow = 1;
    bizEnd = 6;
    econStart = 14;
    maxRow = Math.max(38, maxSeatRow);
    wingStart = 18;
    wingEnd = 28;
    bizGroups = [['A', 'B'], ['D', 'E'], ['G', 'H']];
  } else if (ac.includes('321') && !isKlm) {
    // 대한항공 A321neo: 프레스티지(7~8열), 이코노미(28~52열)
    layoutKey = '3-3';
    label = label || 'Airbus A321neo';
    minRow = 7;
    bizEnd = 8;
    econStart = 28;
    maxRow = Math.max(52, maxSeatRow);
    wingStart = 35;
    wingEnd = 43;
    bizGroups = [['A', 'B'], ['E', 'F']];
  } else if (ac.includes('321') && isKlm) {
    // KLM A321neo: 1열부터 연속 번호 (비즈니스 약 1~5열, 이코노미 6~38열)
    layoutKey = '3-3';
    label = label || 'Airbus A321neo (KLM)';
    minRow = 1;
    bizEnd = 5;
    econStart = 6;
    maxRow = Math.max(38, maxSeatRow);
    wingStart = 12;
    wingEnd = 21;
    bizGroups = [['A', 'C'], ['D', 'F']];
  } else if (ac.includes('737') || ac.includes('320') || ac.includes('220')) {
    layoutKey = ac.includes('220') ? '2-3' : '3-3';
    label = label || '협동체 (B737/A320)';
    minRow = 1;
    bizEnd = isKlm ? 4 : 6;
    econStart = isKlm ? 5 : 7;
    maxRow = Math.max(32, maxSeatRow);
    wingStart = 11;
    wingEnd = 19;
    bizGroups = isKlm ? [['A', 'C'], ['D', 'F']] : [['A', 'B'], ['E', 'F']];
  } else if (ac.includes('ATR') || ac.includes('CRJ') || ac.includes('E190') || ac.includes('E175') || ac.includes('ERJ')) {
    layoutKey = '2-2';
    label = label || '소형 기종';
    minRow = 1;
    bizEnd = 0;
    econStart = 1;
    maxRow = Math.max(20, maxSeatRow);
    wingStart = 6;
    wingEnd = 12;
    bizGroups = [];
  }

  if (explicitLayout && buildGroupsFromLayout(explicitLayout)) {
    layoutKey = explicitLayout;
  }

  if (!layoutKey) {
    layoutKey = '3-3';
  }

  const baseGroups = buildGroupsFromLayout(layoutKey) || [
    ['A', 'B', 'C'],
    ['D', 'E', 'F'],
  ];

  const flatLetters = baseGroups.flat();
  let groups = baseGroups;
  if (layoutKey === '3-3-3' && parsedSeats.some((s) => s.letter === 'K' && !flatLetters.includes('K'))) {
    groups = [
      ['A', 'B', 'C'],
      ['D', 'E', 'G'],
      ['H', 'J', 'K'],
    ];
  } else if (
    layoutKey === '2-4-2' &&
    parsedSeats.some((s) => (s.letter === 'B' || s.letter === 'J') && !flatLetters.includes(s.letter))
  ) {
    groups = [
      ['A', 'B'],
      ['D', 'E', 'F', 'G'],
      ['H', 'J'],
    ];
  } else if (
    layoutKey === '3-4-3' &&
    parsedSeats.some((s) => s.letter === 'G' || s.letter === 'H')
  ) {
    groups = [
      ['A', 'B', 'C'],
      ['D', 'E', 'F', 'G'],
      ['H', 'J', 'K'],
    ];
  }

  return {
    label: label || `배열 ${layoutKey}`,
    layoutKey,
    groups,
    bizGroups,
    minRow,
    bizEnd,
    econStart,
    maxRow,
    wingStart,
    wingEnd,
    totalRowsEst: Math.max(maxRow, maxSeatRow),
  };
}

function getSeatPositionLabel(letter: string, groups: string[][]): '창가석' | '복도석' | '가운데석' {
  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const grp = groups[gIdx];
    const idx = grp.indexOf(letter);
    if (idx === -1) continue;
    if ((gIdx === 0 && idx === 0) || (gIdx === groups.length - 1 && idx === grp.length - 1)) {
      return '창가석';
    }
    if (idx === 0 || idx === grp.length - 1) {
      return '복도석';
    }
    return '가운데석';
  }
  return '가운데석';
}

function getLeftRightLabel(letter: string, groups: string[][]): string {
  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const grp = groups[gIdx];
    if (!grp.includes(letter)) continue;
    if (gIdx === 0) return '기체 왼쪽 구역';
    if (gIdx === groups.length - 1) return '기체 오른쪽 구역';
    return '기체 가운데 구역';
  }
  return '';
}

function calcFuselageRatio(row: number, spec: CabinSpec): number {
  const businessSpan = spec.bizEnd >= spec.minRow ? 0.22 : 0.0;
  if (businessSpan > 0 && row < spec.econStart) {
    const bizCount = Math.max(1, spec.bizEnd - spec.minRow + 1);
    const local = Math.min(1, Math.max(0, (row - spec.minRow) / bizCount));
    return 0.08 + local * businessSpan;
  }
  const econSpan = Math.max(1, spec.maxRow - spec.econStart);
  const local = Math.min(1, Math.max(0, (row - spec.econStart) / econSpan));
  return 0.08 + businessSpan + local * (0.94 - (0.08 + businessSpan));
}

function getCabinZoneInfo(row: number, spec: CabinSpec): { title: string; detail: string } {
  const ratio = calcFuselageRatio(row, spec);
  const pct = Math.round(ratio * 100);
  if (row < spec.econStart) {
    return { title: `전방 비즈니스 구역 (${pct}%)`, detail: '탑승·하차 가장 빠름' };
  }
  if (row < spec.wingStart) {
    return {
      title: `이코노미 앞쪽 (${pct}%)`,
      detail: row <= spec.econStart + 5 ? '하차 빠름 · 기내식 우선 제공' : '날개 바로 앞 · 엔진 소음 적음',
    };
  }
  if (row <= spec.wingEnd) {
    return { title: `날개 중앙 구역 (${pct}%)`, detail: '기류 흔들림 가장 적음' };
  }
  if (ratio <= 0.80) {
    return { title: `날개 뒤쪽·중후방 (${pct}%)`, detail: '창밖 날개 가림 없음' };
  }
  return { title: `기체 맨 뒤쪽·후방 (${pct}%)`, detail: '화장실·갤리 가까움 · 하차 늦은 편' };
}

export const FlightSeatMap: React.FC<Props> = ({
  flightNo,
  seatNo,
  aircraftType,
  seatLayout,
  companionSeats = [],
  checkingAircraft = false,
  onCheckAircraft,
}) => {
  const [viewMode, setViewMode] = useState<'all' | 'zoom'>('all');
  const myRowRef = useRef<HTMLDivElement | null>(null);

  const primarySeat = useMemo(() => parseSeatCode(seatNo), [seatNo]);
  const parsedCompanions = useMemo(
    () =>
      companionSeats
        .map((c) => ({ ...c, parsed: parseSeatCode(c.seatNo) }))
        .filter((c): c is CompanionSeatPin & { parsed: ParsedSeat } => Boolean(c.parsed)),
    [companionSeats]
  );

  const spec = useMemo(
    () =>
      inferCabinSpec(aircraftType, seatLayout, [
        ...(primarySeat ? [primarySeat] : []),
        ...parsedCompanions.map((c) => c.parsed),
      ]),
    [aircraftType, seatLayout, primarySeat, parsedCompanions]
  );

  const companionMap = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const c of parsedCompanions) {
      const list = m.get(c.parsed.raw) || [];
      list.push(c.label);
      m.set(c.parsed.raw, list);
    }
    return m;
  }, [parsedCompanions]);

  if (!spec) {
    return (
      <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 text-[11px] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-start gap-2 min-w-0">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-bold text-amber-950">
              기종 미확인 {flightNo ? `(${flightNo})` : ''} — 잘못된 좌석 배치도 방지를 위해 대기 중
            </div>
            <p className="text-amber-900/90 leading-relaxed">
              좌석 번호(<strong>{primarySeat?.raw || seatNo || '미입력'}</strong>)만으로는 정확한 기종 배열(예: 3-3 vs 3-3-3 / 2-4-2)을 알 수 없습니다. 버튼을 눌러 편명의 실제 기종과 좌석 배열을 먼저 확인하세요.
            </p>
          </div>
        </div>
        {onCheckAircraft && (
          <button
            type="button"
            disabled={checkingAircraft}
            onClick={onCheckAircraft}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 text-white font-bold hover:bg-amber-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingAircraft ? 'animate-spin' : ''}`} />
            {checkingAircraft ? '기종 확인 중...' : '기종·좌석배열 확인'}
          </button>
        )}
      </div>
    );
  }

  const bizRows: number[] = [];
  if (spec.bizGroups.length > 0 && spec.bizEnd >= spec.minRow) {
    for (let r = spec.minRow; r <= spec.bizEnd; r++) bizRows.push(r);
  }

  const econRows: number[] = [];
  if (viewMode === 'all') {
    for (let r = spec.econStart; r <= spec.totalRowsEst; r++) econRows.push(r);
  } else {
    const center = primarySeat?.row || Math.min(Math.max(spec.econStart + 4, spec.wingStart), spec.totalRowsEst);
    const start = Math.max(spec.econStart, center - 3);
    const end = Math.min(spec.totalRowsEst, center + 3);
    for (let r = start; r <= end; r++) econRows.push(r);
  }

  const posLabel = primarySeat ? getSeatPositionLabel(primarySeat.letter, spec.groups) : null;
  const sideLabel = primarySeat ? getLeftRightLabel(primarySeat.letter, spec.groups) : '';
  const zoneInfo = primarySeat ? getCabinZoneInfo(primarySeat.row, spec) : null;
  const isWideBody = spec.groups.length === 3;

  // 비행기 전체 수평 실루엣 SVG 좌표 계산
  const fuselageLeft = 26;
  const fuselageRight = 294;
  const fuselageLen = fuselageRight - fuselageLeft;
  const pinX = primarySeat ? fuselageLeft + calcFuselageRatio(primarySeat.row, spec) * fuselageLen : null;
  const wingStartX = fuselageLeft + calcFuselageRatio(spec.wingStart, spec) * fuselageLen;
  const wingEndX = fuselageLeft + calcFuselageRatio(spec.wingEnd, spec) * fuselageLen;
  const econStartX = fuselageLeft + calcFuselageRatio(spec.econStart, spec) * fuselageLen;

  const getSeatOffsetY = (letter: string): number => {
    const all = spec.groups.flat();
    const idx = all.indexOf(letter);
    if (idx === -1 || all.length <= 1) return 52;
    const norm = idx / (all.length - 1);
    return 40 + norm * 24;
  };
  const pinY = primarySeat ? getSeatOffsetY(primarySeat.letter) : 52;

  const seatBoxClass = viewMode === 'all'
    ? isWideBody
      ? 'w-4 h-4 sm:w-5 sm:h-5 text-[7px] sm:text-[8px]'
      : 'w-5 h-4.5 sm:w-6 sm:h-5 text-[8px] sm:text-[9px]'
    : 'w-6 h-6 text-[9px]';

  const aisleClass = viewMode === 'all'
    ? isWideBody
      ? 'w-1.5 sm:w-2.5'
      : 'w-3 sm:w-4'
    : isWideBody
      ? 'w-3'
      : 'w-5';

  const renderSeatRow = (row: number, groups: string[][], isBiz: boolean) => {
    const isWingRow = !isBiz && row >= spec.wingStart && row <= spec.wingEnd;
    const isPrimaryRow = primarySeat?.row === row;
    return (
      <div
        key={`${isBiz ? 'biz' : 'econ'}-${row}`}
        ref={isPrimaryRow ? myRowRef : undefined}
        className={`relative flex items-center justify-center gap-0.5 sm:gap-1 rounded px-1 py-0.5 ${
          isPrimaryRow ? 'bg-indigo-100/90 ring-1 ring-indigo-300' : ''
        }`}
      >
        {/* 좌측 행 번호 / 날개 바 */}
        <div
          className={`w-5 shrink-0 flex items-center justify-end gap-0.5 text-[8px] sm:text-[9px] font-mono ${
            isPrimaryRow
              ? 'text-indigo-800 font-extrabold'
              : isWingRow
                ? 'text-sky-700 font-bold'
                : 'text-slate-400'
          }`}
        >
          {isWingRow && <span className="w-1 h-3 rounded-full bg-sky-300" />}
          <span>{row}</span>
        </div>

        {groups.map((grp, gIdx) => (
          <React.Fragment key={gIdx}>
            {gIdx > 0 && <div className={`${aisleClass} shrink-0`} />}
            <div className="flex items-center gap-0.5 sm:gap-1">
              {grp.map((letter) => {
                const code = `${row}${letter}`;
                const isMine = primarySeat?.raw === code;
                const companions = companionMap.get(code) || [];
                const isCompanion = !isMine && companions.length > 0;
                return (
                  <div
                    key={code}
                    title={
                      isMine
                        ? `내 좌석 (${code} · ${posLabel})`
                        : isCompanion
                          ? `동행자: ${companions.join(', ')} (${code})`
                          : `${code}${isBiz ? ' (비즈니스)' : ` (${getSeatPositionLabel(letter, groups)})`}`
                    }
                    className={`${seatBoxClass} rounded-t rounded-b-[2px] flex items-center justify-center font-bold transition ${
                      isMine
                        ? 'bg-indigo-600 text-white ring-2 ring-indigo-300 shadow-xs z-10 scale-110'
                        : isCompanion
                          ? 'bg-emerald-600 text-white ring-1 ring-emerald-300'
                          : isBiz
                            ? 'bg-amber-100 text-amber-800 border border-amber-300'
                            : 'bg-slate-100 text-slate-400 border border-slate-200'
                    }`}
                  >
                    {isMine ? letter : isCompanion ? '동' : ''}
                  </div>
                );
              })}
            </div>
          </React.Fragment>
        ))}

        {/* 우측 날개 표시 바 */}
        <div className="w-5 shrink-0 flex items-center justify-start gap-0.5">
          {isWingRow && <span className="w-1 h-3 rounded-full bg-sky-300" title="날개 구역" />}
          {isPrimaryRow && <span className="text-[8px] font-extrabold text-indigo-700">◀</span>}
        </div>
      </div>
    );
  };

  return (
    <div className="bg-slate-50/90 border border-slate-200 rounded-xl p-3 space-y-3 text-[11px]">
      {/* 상단 기종·좌석 헤더 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-slate-900">
            기내 전체 좌석 ({spec.label})
          </span>
          <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 font-mono">
            {spec.layoutKey}
          </span>
          {primarySeat && posLabel && (
            <span
              className={`px-2 py-0.5 rounded-full font-bold ${
                posLabel === '창가석'
                  ? 'bg-sky-100 text-sky-800'
                  : posLabel === '복도석'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
              }`}
            >
              {primarySeat.raw} · {posLabel}
            </span>
          )}
        </div>
        {onCheckAircraft && (
          <button
            type="button"
            disabled={checkingAircraft}
            onClick={onCheckAircraft}
            className="text-[10px] font-semibold text-slate-600 hover:text-indigo-700 hover:underline whitespace-nowrap"
          >
            기종 다시확인
          </button>
        )}
      </div>

      {/* 1. 비행기 전체 수평 실루엣 미니맵 */}
      <div className="bg-white border border-slate-200 rounded-xl p-2.5 space-y-2">
        <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 px-1">
          <span>◀ 기수 (앞 · 조종석)</span>
          <span>꼬리 (뒤 · 화장실) ▶</span>
        </div>

        <svg
          viewBox="0 0 320 104"
          className="w-full h-auto max-w-md mx-auto block select-none"
          role="img"
          aria-label="비행기 전체 좌석 위치도"
        >
          <path
            d={`M ${wingStartX} 34 L ${wingStartX + 26} 4 L ${wingEndX + 10} 4 L ${wingEndX} 34 Z`}
            fill="#dbeafe"
            stroke="#93c5fd"
            strokeWidth="1"
          />
          <path
            d={`M ${wingStartX} 70 L ${wingStartX + 26} 100 L ${wingEndX + 10} 100 L ${wingEndX} 70 Z`}
            fill="#dbeafe"
            stroke="#93c5fd"
            strokeWidth="1"
          />
          <path d="M 278 36 L 298 16 L 310 16 L 296 38 Z" fill="#e2e8f0" stroke="#cbd5e1" strokeWidth="1" />
          <path d="M 278 68 L 298 88 L 310 88 L 296 66 Z" fill="#e2e8f0" stroke="#cbd5e1" strokeWidth="1" />
          <path
            d="M 8 52 Q 8 34 38 34 L 278 34 Q 306 38 312 52 Q 306 66 278 70 L 38 70 Q 8 70 8 52 Z"
            fill="#f8fafc"
            stroke="#64748b"
            strokeWidth="1.5"
          />
          <path d="M 18 45 Q 15 52 18 59 L 25 57 Q 23 52 25 47 Z" fill="#475569" />

          {bizRows.length > 0 && (
            <>
              <line x1={econStartX} y1={35} x2={econStartX} y2={69} stroke="#94a3b8" strokeDasharray="2 2" strokeWidth="1" />
              <text x={(fuselageLeft + econStartX) / 2} y={54} fontSize="6.5" textAnchor="middle" fill="#64748b" fontWeight="600">
                비즈니스
              </text>
            </>
          )}
          <text x={(wingStartX + wingEndX) / 2} y={18} fontSize="7" textAnchor="middle" fill="#1d4ed8" fontWeight="700">
            날개 (흔들림 적음)
          </text>

          {parsedCompanions.map((c, idx) => {
            const cx = fuselageLeft + calcFuselageRatio(c.parsed.row, spec) * fuselageLen;
            const cy = getSeatOffsetY(c.parsed.letter);
            return (
              <circle
                key={`${c.parsed.raw}-${idx}`}
                cx={cx}
                cy={cy}
                r="4"
                fill="#059669"
                stroke="#ffffff"
                strokeWidth="1.2"
              />
            );
          })}

          {pinX !== null && primarySeat && (
            <g>
              <line x1={pinX} y1={28} x2={pinX} y2={76} stroke="#4f46e5" strokeWidth="1" strokeDasharray="2 2" opacity="0.65" />
              <circle cx={pinX} cy={pinY} r="7" fill="#4f46e5" opacity="0.2" />
              <circle cx={pinX} cy={pinY} r="4.8" fill="#4f46e5" stroke="#ffffff" strokeWidth="1.5" />
              <rect x={Math.min(266, Math.max(24, pinX - 20))} y={12} width="40" height="13" rx="4" fill="#312e81" />
              <text
                x={Math.min(286, Math.max(44, pinX))}
                y={21}
                fontSize="7.5"
                textAnchor="middle"
                fill="#ffffff"
                fontWeight="700"
              >
                내 좌석 {primarySeat.raw}
              </text>
            </g>
          )}
        </svg>

        {primarySeat && zoneInfo ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[11px]">
            <div className="bg-indigo-50/70 border border-indigo-100 rounded-lg px-2.5 py-1.5">
              <div className="text-[10px] text-indigo-700 font-semibold">앞·뒤 위치</div>
              <div className="font-bold text-slate-900">{zoneInfo.title}</div>
            </div>
            <div className="bg-emerald-50/70 border border-emerald-100 rounded-lg px-2.5 py-1.5">
              <div className="text-[10px] text-emerald-700 font-semibold">좌·우 위치</div>
              <div className="font-bold text-slate-900">
                {sideLabel} · {posLabel} ({primarySeat.letter})
              </div>
            </div>
            <div className="bg-slate-100/80 border border-slate-200 rounded-lg px-2.5 py-1.5">
              <div className="text-[10px] text-slate-600 font-semibold">탑승 체감</div>
              <div className="font-bold text-slate-900">{zoneInfo.detail}</div>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-slate-500 bg-slate-50 border border-dashed border-slate-300 rounded-lg px-2.5 py-1.5">
            <Info className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            <span>
              좌석 번호(예: 32C, 14A)가 등록되면 비행기 전체 실루엣 위에 정확한 위치가 표시됩니다.
            </span>
          </div>
        )}
      </div>

      {/* 2. 비행기 전체 좌석표 (기본: 전체 보기) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5 text-[10px] font-bold">
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`px-2.5 py-1 rounded-md transition ${
                viewMode === 'all' ? 'bg-white text-indigo-800 shadow-2xs' : 'text-slate-600'
              }`}
            >
              전체 좌석 ({bizRows.length + (spec.totalRowsEst - spec.econStart + 1)}열)
            </button>
            <button
              type="button"
              onClick={() => setViewMode('zoom')}
              className={`px-2.5 py-1 rounded-md transition ${
                viewMode === 'zoom' ? 'bg-white text-indigo-800 shadow-2xs' : 'text-slate-600'
              }`}
            >
              주변 확대 (±3열)
            </button>
          </div>
          {primarySeat && viewMode === 'all' && (
            <button
              type="button"
              onClick={() => myRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 font-bold text-[10px] hover:bg-indigo-100"
            >
              <Crosshair className="w-3 h-3" />
              내 좌석({primarySeat.raw})으로 이동
            </button>
          )}
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="inline-block min-w-[260px] mx-auto w-full">
            <div className="text-center text-[10px] font-bold text-slate-400 tracking-wide mb-1">
              ▲ 기수 (조종석 / 탑승구 앞쪽)
            </div>

            <div className="relative bg-white border-x-4 border-slate-300 rounded-t-[48px] rounded-b-[28px] px-2 sm:px-3 pt-5 pb-4 mx-auto max-w-md shadow-2xs space-y-0.5">
              {/* 비즈니스(프레스티지) 구역 */}
              {viewMode === 'all' && bizRows.length > 0 && (
                <div className="pb-2 mb-2 border-b border-dashed border-slate-300 space-y-0.5">
                  <div className="text-center text-[9px] font-bold text-amber-800 mb-1">
                    비즈니스 / 프레스티지 ({spec.minRow}~{spec.bizEnd}열)
                  </div>
                  <div className="flex items-center justify-center gap-0.5 sm:gap-1 px-1 mb-0.5">
                    <div className="w-5 shrink-0" />
                    {spec.bizGroups.map((grp, gIdx) => (
                      <React.Fragment key={gIdx}>
                        {gIdx > 0 && <div className={`${aisleClass} shrink-0`} />}
                        <div className="flex items-center gap-0.5 sm:gap-1">
                          {grp.map((letter) => (
                            <div
                              key={letter}
                              className={`${
                                isWideBody ? 'w-4 sm:w-5' : 'w-5 sm:w-6'
                              } text-center text-[8px] font-bold text-amber-700`}
                            >
                              {letter}
                            </div>
                          ))}
                        </div>
                      </React.Fragment>
                    ))}
                    <div className="w-5 shrink-0" />
                  </div>
                  {bizRows.map((r) => renderSeatRow(r, spec.bizGroups, true))}
                </div>
              )}

              {/* 이코노미 구역 헤더 */}
              <div className="text-center text-[9px] font-bold text-slate-500 mb-1">
                이코노미 클래스 ({spec.econStart}~{spec.totalRowsEst}열 · {spec.layoutKey})
              </div>
              <div className="flex items-center justify-center gap-0.5 sm:gap-1 px-1 mb-0.5 sticky top-0 bg-white/95 z-10 py-0.5">
                <div className="w-5 shrink-0" />
                {spec.groups.map((grp, gIdx) => (
                  <React.Fragment key={gIdx}>
                    {gIdx > 0 && (
                      <div className={`${aisleClass} shrink-0 text-center text-[7px] text-slate-300`}>
                        통
                      </div>
                    )}
                    <div className="flex items-center gap-0.5 sm:gap-1">
                      {grp.map((letter) => (
                        <div
                          key={letter}
                          className={`${
                            viewMode === 'all'
                              ? isWideBody
                                ? 'w-4 sm:w-5'
                                : 'w-5 sm:w-6'
                              : 'w-6'
                          } text-center text-[9px] font-bold text-slate-500`}
                        >
                          {letter}
                        </div>
                      ))}
                    </div>
                  </React.Fragment>
                ))}
                <div className="w-5 shrink-0" />
              </div>

              {/* 이코노미 전체 행 렌더링 */}
              {econRows.map((r) => renderSeatRow(r, spec.groups, false))}
            </div>

            <div className="text-center text-[10px] text-slate-400 mt-1">
              ▼ 기미 (꼬리 / 화장실·갤리 방향)
            </div>
          </div>
        </div>
      </div>

      {/* 범례 */}
      <div className="flex flex-wrap items-center justify-center gap-3 text-[10px] text-slate-500">
        <span className="inline-flex items-center gap-1">
          <span className="w-3 h-3 rounded-sm bg-indigo-600 inline-block" />
          내 좌석{primarySeat ? ` (${primarySeat.raw})` : ''}
        </span>
        {parsedCompanions.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded-sm bg-emerald-600 inline-block" />
            동행자 좌석
          </span>
        )}
        {bizRows.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded-sm bg-amber-100 border border-amber-300 inline-block" />
            비즈니스석
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <span className="w-3 h-3 rounded-sm bg-slate-100 border border-slate-200 inline-block" />
          일반 좌석
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-1 h-3 rounded-full bg-sky-300 inline-block" />
          날개 구역
        </span>
      </div>
    </div>
  );
};
