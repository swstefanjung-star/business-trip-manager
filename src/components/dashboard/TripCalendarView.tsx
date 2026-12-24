import React, { useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Plus, Sparkles } from 'lucide-react';
import { SCHEDULE_TYPE_LABELS, ScheduleItem, TripBundle } from '../../types/trip';
import { CountryFlag } from '../common/CountryFlag';

interface Props {
  bundles: TripBundle[];
  onSelectTrip: (tripId: string) => void;
  onOpenQuickIntake: () => void;
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const TRIP_BAR_COLORS = [
  'bg-blue-600 text-white',
  'bg-emerald-600 text-white',
  'bg-indigo-600 text-white',
  'bg-amber-600 text-white',
  'bg-rose-600 text-white',
  'bg-teal-600 text-white',
];

function toYmd(y: number, mZero: number, d: number): string {
  return `${y}-${String(mZero + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export const TripCalendarView: React.FC<Props> = ({ bundles, onSelectTrip, onOpenQuickIntake }) => {
  const initialDate = bundles[0]?.trip.startDate ? new Date(`${bundles[0].trip.startDate}T00:00:00`) : new Date();
  const [year, setYear] = useState(initialDate.getFullYear());
  const [month, setMonth] = useState(initialDate.getMonth());
  const [selectedDay, setSelectedDay] = useState<string>(
    bundles[0]?.trip.startDate || new Date().toISOString().slice(0, 10)
  );

  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const prevMonth = () => {
    if (month === 0) {
      setYear((y) => y - 1);
      setMonth(11);
    } else {
      setMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (month === 11) {
      setYear((y) => y + 1);
      setMonth(0);
    } else {
      setMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    const now = new Date();
    setYear(now.getFullYear());
    setMonth(now.getMonth());
    setSelectedDay(now.toISOString().slice(0, 10));
  };

  const todayStr = new Date().toISOString().slice(0, 10);

  // 선택된 날짜의 출장 & 세부 일정 집계
  const tripsOnSelected = bundles.filter(
    (b) => b.trip.startDate <= selectedDay && selectedDay <= b.trip.endDate
  );
  const schedulesOnSelected: { bundle: TripBundle; sched: ScheduleItem }[] = [];
  for (const b of bundles) {
    for (const s of b.schedules) {
      if (s.date === selectedDay) schedulesOnSelected.push({ bundle: b, sched: s });
    }
  }
  schedulesOnSelected.sort((a, b) => a.sched.startTime.localeCompare(b.sched.startTime));

  // 등록된 출장이 있는 월(YYYY-MM) 목록 (빠른 이동 칩용)
  const tripMonths = Array.from(
    new Map(
      bundles
        .filter((b) => b.trip.startDate)
        .sort((a, b) => a.trip.startDate.localeCompare(b.trip.startDate))
        .map((b) => {
          const ym = b.trip.startDate.slice(0, 7);
          const count = bundles.filter((x) => x.trip.startDate.slice(0, 7) === ym).length;
          return [ym, count];
        })
    ).entries()
  );

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* 달력 헤더 */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 sm:p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3">
            <CalendarIcon className="w-4 h-4 sm:w-5 sm:h-5 text-blue-700 shrink-0" />
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 whitespace-nowrap">
              {year}년 {month + 1}월
            </h2>
            <div className="flex items-center gap-1">
              <button
                onClick={prevMonth}
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 active:bg-slate-100"
                aria-label="이전 달"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={goToday}
                className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-200 hover:bg-slate-50 whitespace-nowrap"
              >
                오늘
              </button>
              <button
                onClick={nextMonth}
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 active:bg-slate-100"
                aria-label="다음 달"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
          <button
            onClick={onOpenQuickIntake}
            className="inline-flex items-center gap-1 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" /> Gmail 접수
          </button>
        </div>

        {/* 출장 있는 달 빠른 점프 */}
        {tripMonths.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-slate-100 text-[11px]">
            <span className="text-slate-400 font-semibold shrink-0">출장 월:</span>
            {tripMonths.map(([ym, cnt]) => {
              const [yStr, mStr] = ym.split('-');
              const yNum = Number(yStr);
              const mZero = Number(mStr) - 1;
              const isCurrent = year === yNum && month === mZero;
              return (
                <button
                  key={ym}
                  type="button"
                  onClick={() => {
                    setYear(yNum);
                    setMonth(mZero);
                    const firstInMonth = bundles.find((b) => b.trip.startDate.startsWith(ym));
                    if (firstInMonth) setSelectedDay(firstInMonth.trip.startDate);
                  }}
                  className={`px-2.5 py-1 rounded-full font-bold whitespace-nowrap shrink-0 transition ${
                    isCurrent
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {yNum}.{mStr} ({cnt}건)
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 sm:gap-4">
        {/* 월간 달력 본체 */}
        <div className="xl:col-span-9 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200 text-center text-[11px] sm:text-xs font-bold">
            {WEEKDAYS.map((w, idx) => (
              <div
                key={w}
                className={`py-2 ${idx === 0 ? 'text-rose-600' : idx === 6 ? 'text-blue-700' : 'text-slate-600'}`}
              >
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
            {cells.map((day, i) => {
              if (!day) {
                return <div key={`empty-${i}`} className="min-h-[54px] sm:min-h-[104px] bg-slate-50/40" />;
              }
              const ymd = toYmd(year, month, day);
              const isToday = ymd === todayStr;
              const isSelected = ymd === selectedDay;
              const dayTrips = bundles.filter((b) => b.trip.startDate <= ymd && ymd <= b.trip.endDate);
              const daySchedCount = bundles.reduce(
                (cnt, b) => cnt + b.schedules.filter((s) => s.date === ymd).length,
                0
              );

              return (
                <div
                  key={ymd}
                  onClick={() => setSelectedDay(ymd)}
                  className={`min-h-[54px] sm:min-h-[104px] p-1 sm:p-1.5 cursor-pointer transition flex flex-col gap-0.5 sm:gap-1 min-w-0 ${
                    isSelected ? 'bg-blue-50/80 ring-2 ring-inset ring-blue-500' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-0.5">
                    <span
                      className={`text-[11px] sm:text-xs font-bold w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center shrink-0 ${
                        isToday
                          ? 'bg-blue-700 text-white'
                          : i % 7 === 0
                            ? 'text-rose-600'
                            : i % 7 === 6
                              ? 'text-blue-700'
                              : 'text-slate-700'
                      }`}
                    >
                      {day}
                    </span>
                    {daySchedCount > 0 && (
                      <>
                        <span className="sm:hidden w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0 mr-0.5" />
                        <span className="hidden sm:inline-block text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold whitespace-nowrap">
                          일정 {daySchedCount}
                        </span>
                      </>
                    )}
                  </div>

                  {/* 모바일: 좁은 셀에 깨지지 않는 컴팩트 바 */}
                  <div className="sm:hidden space-y-0.5 overflow-hidden">
                    {dayTrips.slice(0, 2).map((b, idx) => {
                      const colorClass = TRIP_BAR_COLORS[idx % TRIP_BAR_COLORS.length];
                      const shortCity = (b.trip.destinationCity || b.trip.destinationCountry || b.trip.title).slice(0, 3);
                      return (
                        <div
                          key={b.trip.id}
                          className={`w-full px-1 py-0.5 rounded text-[9px] leading-tight font-bold text-center truncate ${colorClass}`}
                        >
                          {shortCity}
                        </div>
                      );
                    })}
                    {dayTrips.length > 2 && (
                      <div className="text-[8px] text-center text-slate-500 font-bold">+{dayTrips.length - 2}</div>
                    )}
                  </div>

                  {/* 데스크톱: 국기 + 도시명 전체 버튼 */}
                  <div className="hidden sm:block space-y-1 overflow-hidden">
                    {dayTrips.slice(0, 3).map((b, idx) => {
                      const colorClass = TRIP_BAR_COLORS[idx % TRIP_BAR_COLORS.length];
                      return (
                        <button
                          key={b.trip.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectTrip(b.trip.id);
                          }}
                          className={`w-full text-left px-1.5 py-0.5 rounded text-[10px] font-bold truncate flex items-center gap-1 hover:opacity-90 ${colorClass}`}
                          title={`${b.trip.title} (${b.trip.startDate}~${b.trip.endDate})`}
                        >
                          <CountryFlag country={b.trip.destinationCountry} city={b.trip.destinationCity} size="sm" />
                          <span className="truncate">{b.trip.destinationCity || b.trip.title}</span>
                        </button>
                      );
                    })}
                    {dayTrips.length > 3 && (
                      <div className="text-[10px] text-slate-500 pl-1">+{dayTrips.length - 3}건 더보기</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 우측/하단 선택일 상세 패널 */}
        <div className="xl:col-span-3 bg-white rounded-xl border border-slate-200 p-3.5 sm:p-4 space-y-3.5 text-xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div>
              <div className="font-extrabold text-slate-900 text-sm">{selectedDay}</div>
              <div className="text-slate-500">출장 {tripsOnSelected.length}건 · 세부 일정 {schedulesOnSelected.length}건</div>
            </div>
            <button
              onClick={onOpenQuickIntake}
              className="p-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100"
              title="빠른 접수"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-2">
            <div className="font-bold text-slate-700">진행 중인 출장</div>
            {tripsOnSelected.length === 0 ? (
              <p className="text-slate-400">이 날짜에 등록된 출장이 없습니다.</p>
            ) : (
              tripsOnSelected.map((b) => (
                <div
                  key={b.trip.id}
                  onClick={() => onSelectTrip(b.trip.id)}
                  className="p-2.5 rounded-lg border border-slate-200 hover:border-blue-400 cursor-pointer space-y-1"
                >
                  <div className="flex items-center gap-1.5 font-bold text-slate-900">
                    <CountryFlag country={b.trip.destinationCountry} city={b.trip.destinationCity} size="sm" />
                    <span className="truncate">{b.trip.title}</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {b.trip.startDate} ~ {b.trip.endDate} · 클릭해 열기 →
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="font-bold text-slate-700">시간대별 일정</div>
            {schedulesOnSelected.length === 0 ? (
              <p className="text-slate-400">등록된 세부 일정이 없습니다.</p>
            ) : (
              schedulesOnSelected.map(({ bundle, sched }) => (
                <div
                  key={sched.id}
                  onClick={() => onSelectTrip(bundle.trip.id)}
                  className="p-2.5 rounded-lg bg-slate-50 hover:bg-blue-50 border border-slate-200 cursor-pointer space-y-0.5"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-blue-700">
                      {sched.startTime} ~ {sched.endTime}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                      {SCHEDULE_TYPE_LABELS[sched.type]}
                    </span>
                  </div>
                  <div className="font-bold text-slate-900">{sched.title}</div>
                  {sched.location && <div className="text-[11px] text-slate-500">{sched.location}</div>}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
