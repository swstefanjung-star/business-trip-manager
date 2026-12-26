import React, { useMemo, useState } from 'react';
import { AlertCircle, Info, RefreshCw } from 'lucide-react';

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

  // 기종과 좌석배열이 모두 비어 있으면 행 번호 등으로 섣불리 추정하지 않고 null 반환
  if (!hasVerifiedInfo) return null;

  const maxRow = parsedSeats.reduce((acc, s) => Math.max(acc, s.row), 0);

  let layoutKey = '';
  let label = aircraftType?.trim() || '';
  let wingStart = 12;
  let wingEnd = 22;
  let totalRowsEst = 32;

  if (ac.includes('777') || ac.includes('380')) {
    layoutKey = '3-4-3';
    label = label || 'Boeing 777';
    wingStart = 20;
    wingEnd = 36;
    totalRowsEst = 52;
  } else if (ac.includes('787') || ac.includes('350')) {
    layoutKey = '3-3-3';
    label = label || (ac.includes('350') ? 'Airbus A350' : 'Boeing 787');
    wingStart = 18;
    wingEnd = 32;
    totalRowsEst = 46;
  } else if (ac.includes('330')) {
    layoutKey = '2-4-2';
    label = label || 'Airbus A330';
    wingStart = 18;
    wingEnd = 30;
    totalRowsEst = 42;
  } else if (ac.includes('767')) {
    layoutKey = '2-3-2';
    label = label || 'Boeing 767';
    wingStart = 16;
    wingEnd = 28;
    totalRowsEst = 38;
  } else if (ac.includes('737') || ac.includes('320') || ac.includes('321') || ac.includes('220')) {
    layoutKey = ac.includes('220') ? '2-3' : '3-3';
    label = label || '협동체 (B737/A321)';
    wingStart = maxRow >= 40 ? 32 : 11;
    wingEnd = maxRow >= 40 ? 44 : 20;
    totalRowsEst = maxRow >= 40 ? Math.max(50, maxRow + 3) : 32;
  } else if (ac.includes('ATR') || ac.includes('CRJ') || ac.includes('E190') || ac.includes('E175') || ac.includes('ERJ')) {
    layoutKey = '2-2';
    label = label || '소형 기종';
    wingStart = 6;
    wingEnd = 12;
    totalRowsEst = 20;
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

  // 실제 좌석 문자가 현재 그룹에 없으면 해당 항공사 문자 체계 보정 (예: 3-3-3의 H/J/K)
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
    wingStart,
    wingEnd,
    totalRowsEst: Math.max(totalRowsEst, maxRow + 4),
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

function getCabinZoneLabel(row: number, spec: CabinSpec): string {
  if (row <= Math.max(5, Math.floor(spec.totalRowsEst * 0.2))) return '앞쪽 (하차 빠름)';
  if (row >= spec.wingStart && row <= spec.wingEnd) return '날개 구역 (흔들림 적음)';
  if (row < spec.wingStart) return '중전방 구역';
  if (row <= Math.floor(spec.totalRowsEst * 0.72)) return '중후방 구역';
  return '뒤쪽 (후방 구역)';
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
  const [expandedRows, setExpandedRows] = useState(false);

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

  // 기종 및 좌석 배열이 확인되지 않은 경우: 엉뚱한 배치도를 그리지 않고 먼저 기종 확인을 유도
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

  const rows = (() => {
    const radius = expandedRows ? 5 : 2;
    const center = primarySeat?.row || Math.min(Math.max(10, spec.wingStart), spec.totalRowsEst);
    const start = Math.max(1, center - radius);
    const end = Math.min(spec.totalRowsEst, center + radius);
    const list: number[] = [];
    for (let r = start; r <= end; r++) list.push(r);
    return list;
  })();

  const posLabel = primarySeat ? getSeatPositionLabel(primarySeat.letter, spec.groups) : null;
  const zoneLabel = primarySeat ? getCabinZoneLabel(primarySeat.row, spec) : null;
  const isWideBody = spec.groups.length === 3;

  return (
    <div className="bg-slate-50/90 border border-slate-200 rounded-xl p-3 space-y-2.5 text-[11px]">
      {/* 상단 기종·좌석 특성 요약 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-slate-900">
            기내 좌석 위치 ({spec.label})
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
          {zoneLabel && (
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 font-semibold">
              {zoneLabel}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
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
          <button
            type="button"
            onClick={() => setExpandedRows((v) => !v)}
            className="text-[10px] font-semibold text-indigo-700 hover:underline whitespace-nowrap"
          >
            {expandedRows ? '주변 ±2열만 보기' : '앞뒤 ±5열 넓게 보기'}
          </button>
        </div>
      </div>

      {!primarySeat && (
        <div className="flex items-center gap-1.5 text-slate-500 bg-white border border-dashed border-slate-300 rounded-lg px-2.5 py-1.5">
          <Info className="w-3.5 h-3.5 shrink-0 text-slate-400" />
          <span>
            좌석 번호(예: 32C, 14A)가 등록되면 항공기 내부의 정확한 위치가 아래 배치도에 표시됩니다.
          </span>
        </div>
      )}

      {/* 항공기 동체 좌석 배치도 */}
      <div className="overflow-x-auto pb-1">
        <div className="inline-block min-w-[260px] mx-auto w-full">
          <div className="text-center text-[10px] font-bold text-slate-400 tracking-wide mb-1.5">
            ▲ 기수 (조종석 방향)
          </div>

          <div className="relative bg-white border-x-4 border-slate-300 rounded-2xl px-3 py-2.5 mx-auto max-w-md shadow-2xs space-y-1.5">
            {/* 열 문자 헤더 */}
            <div className="flex items-center justify-center gap-1">
              <div className="w-5 shrink-0" />
              {spec.groups.map((grp, gIdx) => (
                <React.Fragment key={gIdx}>
                  {gIdx > 0 && <div className={isWideBody ? 'w-3 shrink-0' : 'w-5 shrink-0'} />}
                  <div className="flex items-center gap-1">
                    {grp.map((letter) => (
                      <div
                        key={letter}
                        className="w-6 text-center text-[10px] font-bold text-slate-400"
                      >
                        {letter}
                      </div>
                    ))}
                  </div>
                </React.Fragment>
              ))}
              <div className="w-5 shrink-0" />
            </div>

            {/* 좌석 행 렌더링 */}
            {rows.map((row) => {
              const isWingRow = row >= spec.wingStart && row <= spec.wingEnd;
              const isPrimaryRow = primarySeat?.row === row;
              return (
                <div
                  key={row}
                  className={`relative flex items-center justify-center gap-1 rounded-md py-0.5 ${
                    isPrimaryRow ? 'bg-indigo-50/70' : ''
                  }`}
                >
                  {/* 행 번호 */}
                  <div
                    className={`w-5 shrink-0 text-[9px] text-center font-mono ${
                      isWingRow ? 'text-sky-600 font-bold' : 'text-slate-400'
                    }`}
                    title={isWingRow ? '날개 위치 구역' : undefined}
                  >
                    {row}
                  </div>

                  {spec.groups.map((grp, gIdx) => (
                    <React.Fragment key={gIdx}>
                      {gIdx > 0 && (
                        <div
                          className={`${
                            isWideBody ? 'w-3' : 'w-5'
                          } shrink-0 text-center text-[8px] text-slate-300 select-none`}
                        >
                          {row === rows[0] ? '통' : ''}
                        </div>
                      )}
                      <div className="flex items-center gap-1">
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
                                    : `${code} (${getSeatPositionLabel(letter, spec.groups)})`
                              }
                              className={`w-6 h-6 rounded-t-md rounded-b-sm flex items-center justify-center text-[9px] font-bold transition ${
                                isMine
                                  ? 'bg-indigo-600 text-white ring-2 ring-indigo-300 shadow-xs scale-105'
                                  : isCompanion
                                    ? 'bg-emerald-600 text-white ring-1 ring-emerald-300'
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

                  {/* 우측 날개 바 */}
                  <div className="w-5 shrink-0 flex items-center justify-center">
                    {isWingRow && (
                      <span
                        className="w-1.5 h-5 rounded-full bg-sky-200"
                        title="날개 구역"
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="text-center text-[10px] text-slate-400 mt-1.5">
            ▼ 기미 (꼬리 방향)
          </div>
        </div>
      </div>

      {/* 범례 */}
      <div className="flex flex-wrap items-center justify-center gap-3 text-[10px] text-slate-500 pt-0.5">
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
        <span className="inline-flex items-center gap-1">
          <span className="w-3 h-3 rounded-sm bg-slate-100 border border-slate-200 inline-block" />
          일반 좌석
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-1.5 h-3 rounded-full bg-sky-200 inline-block" />
          날개 구역
        </span>
      </div>
    </div>
  );
};
