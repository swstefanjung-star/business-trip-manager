import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Clock,
  CloudSun,
  Coins,
  ExternalLink,
  Handshake,
  MapPin,
  PhoneCall,
  Plug,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { TripBundle } from '../../types/trip';
import { AIRPORT_COORDS, extractAirportCode, resolveCountryGuide } from '../../utils/countryGuide';
import { fetchFreeExchangeRateToKrw } from '../../utils/exchangeRate';
import { buildGoogleMapDirectionsUrl, buildGoogleMapSearchUrl } from '../../utils/mapLinks';
import {
  DestinationWeather,
  describeWeatherCode,
  fetchFreeDestinationWeather,
  geocodePlaceFree,
  resolveCityCoords,
} from '../../utils/weatherAndGeo';
import { CountryFlag } from '../common/CountryFlag';

interface Props {
  bundle: TripBundle;
}

interface MapPinItem {
  id: string;
  kind: 'airport' | 'hotel' | 'schedule' | 'restaurant';
  title: string;
  subtitle: string;
  lat: number;
  lng: number;
  searchQuery: string;
}

interface RouteLine {
  label: string;
  from: [number, number];
  to: [number, number];
}

function makePinIcon(kind: MapPinItem['kind']): L.DivIcon {
  const styles: Record<MapPinItem['kind'], { bg: string; emoji: string }> = {
    airport: { bg: '#1d4ed8', emoji: '✈' },
    hotel: { bg: '#059669', emoji: '🏨' },
    schedule: { bg: '#6d28d9', emoji: '📍' },
    restaurant: { bg: '#d97706', emoji: '🍽' },
  };
  const s = styles[kind];
  return L.divIcon({
    className: 'tripflow-map-pin',
    html: `<div style="width:30px;height:30px;border-radius:9999px;background:${s.bg};color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px;border:2.5px solid #fff;box-shadow:0 2px 8px rgba(15,23,42,0.35);">${s.emoji}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -14],
  });
}

function distSq(a: [number, number], b: [number, number]): number {
  const dLat = a[0] - b[0];
  const dLng = a[1] - b[1];
  return dLat * dLat + dLng * dLng;
}

export const DestinationGuideAndMap: React.FC<Props> = ({ bundle }) => {
  const guide = resolveCountryGuide(bundle.trip.destinationCountry, bundle.trip.destinationCity);
  const [weather, setWeather] = useState<DestinationWeather | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [liveRate, setLiveRate] = useState<string>('');

  const [pins, setPins] = useState<MapPinItem[]>([]);
  const [routeLines, setRouteLines] = useState<RouteLine[]>([]);
  const [mapLoading, setMapLoading] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markerMapRef = useRef<Map<string, L.Marker>>(new Map());

  const loadWeather = async () => {
    setWeatherLoading(true);
    try {
      const w = await fetchFreeDestinationWeather(bundle.trip.destinationCountry, bundle.trip.destinationCity);
      setWeather(w);
    } finally {
      setWeatherLoading(false);
    }
  };

  const loadRate = async () => {
    const code = guide.currencyCode || bundle.trip.defaultCurrency;
    if (code === 'KRW') {
      setLiveRate('1 KRW = 1원');
      return;
    }
    const res = await fetchFreeExchangeRateToKrw(code);
    if (res) {
      setLiveRate(`1 ${code} ≈ ${res.rate.toLocaleString('ko-KR')}원 (${res.date} 기준)`);
    }
  };

  // 공항·호텔·일정·식당·이동경로 좌표 무료 수집
  const loadMapPoints = async () => {
    setMapLoading(true);
    try {
      const cityCenter = await resolveCityCoords(bundle.trip.destinationCountry, bundle.trip.destinationCity);
      const centerPair: [number, number] = [cityCenter.lat, cityCenter.lng];
      const nextPins: MapPinItem[] = [];
      const seenCodes = new Set<string>();

      // 1. 항공권에서 현지 공항 추출 (출발/도착 중 방문 도시와 가까운 공항 우선)
      for (const flt of bundle.flights) {
        for (const raw of [flt.arrivalAirport, flt.departureAirport]) {
          const code = extractAirportCode(raw);
          if (code && !seenCodes.has(code)) {
            const ap = AIRPORT_COORDS[code];
            // 목적지 도시 반경 약 150km 이내 공항만 지도에 표시 (인천↔도쿄처럼 1200km 떨어진 출발지 제외)
            if (distSq([ap.lat, ap.lng], centerPair) < 4.5) {
              seenCodes.add(code);
              nextPins.push({
                id: `airport-${code}`,
                kind: 'airport',
                title: ap.name,
                subtitle: `${flt.airline} ${flt.flightNo} ${flt.arrivalTerminal || flt.departureTerminal || ''}`.trim(),
                lat: ap.lat,
                lng: ap.lng,
                searchQuery: ap.name,
              });
            }
          }
        }
      }

      // 2. 호텔예약확약서 위치 지오코딩
      for (const h of bundle.hotels || []) {
        const coords =
          (await geocodePlaceFree(h.address || h.hotelName, bundle.trip.destinationCity, bundle.trip.destinationCountry)) ||
          (await geocodePlaceFree(h.hotelName, bundle.trip.destinationCity, bundle.trip.destinationCountry));
        const finalCoords: [number, number] = coords || [centerPair[0] + 0.008, centerPair[1] + 0.008];
        nextPins.push({
          id: `hotel-${h.id}`,
          kind: 'hotel',
          title: h.hotelName,
          subtitle: `체크인 ${h.checkInDate} ~ ${h.checkOutDate} · ${h.address || ''}`,
          lat: finalCoords[0],
          lng: finalCoords[1],
          searchQuery: `${h.hotelName} ${h.address}`,
        });
      }

      // 3. 주요 일정(회의/업무) 위치 지오코딩 (최대 5곳)
      const uniqueLocs = new Set<string>();
      for (const s of bundle.schedules.filter((x) => x.type === 'meeting' || x.type === 'other').slice(0, 5)) {
        const key = (s.address || s.location || '').trim();
        if (!key || uniqueLocs.has(key)) continue;
        uniqueLocs.add(key);
        const coords = await geocodePlaceFree(key, bundle.trip.destinationCity, bundle.trip.destinationCountry);
        if (coords && distSq(coords, centerPair) < 4.5) {
          nextPins.push({
            id: `sched-${s.id}`,
            kind: 'schedule',
            title: s.title,
            subtitle: `${s.date} ${s.startTime} · ${s.location}`,
            lat: coords[0],
            lng: coords[1],
            searchQuery: key,
          });
        }
      }

      // 4. 위치 기반 추천 식당 위치 지오코딩 (최대 4곳)
      const mapRests = [
        ...bundle.restaurants,
        ...(bundle.trip.settlementMeta?.mealRecommendations || []),
      ].slice(0, 4);
      for (const r of mapRests) {
        const q = (r.address || r.name).trim();
        if (!q) continue;
        const coords = await geocodePlaceFree(q, bundle.trip.destinationCity, bundle.trip.destinationCountry);
        if (coords && distSq(coords, centerPair) < 4.5) {
          nextPins.push({
            id: `rest-${r.id}`,
            kind: 'restaurant',
            title: r.name,
            subtitle: `${r.cuisine} · ${r.address}`,
            lat: coords[0],
            lng: coords[1],
            searchQuery: `${r.name} ${r.address}`,
          });
        }
      }

      // 핀이 하나도 없으면 도시 중심 핀 1개 표시
      if (nextPins.length === 0) {
        nextPins.push({
          id: 'city-center',
          kind: 'schedule',
          title: `${bundle.trip.destinationCountry} ${bundle.trip.destinationCity}`.trim(),
          subtitle: '출장 방문 지역 중심',
          lat: centerPair[0],
          lng: centerPair[1],
          searchQuery: `${bundle.trip.destinationCountry} ${bundle.trip.destinationCity}`,
        });
      }

      // 5. 이동경로 연결선 구성 (등록된 routes 지오코딩 + 공항→호텔→미팅 기본 연결)
      const lines: RouteLine[] = [];
      for (const rt of bundle.routes.slice(0, 5)) {
        const fromC = await geocodePlaceFree(rt.origin, bundle.trip.destinationCity, bundle.trip.destinationCountry);
        const toC = await geocodePlaceFree(rt.destination, bundle.trip.destinationCity, bundle.trip.destinationCountry);
        if (fromC && toC && distSq(fromC, centerPair) < 6 && distSq(toC, centerPair) < 6) {
          lines.push({ label: `${rt.origin} → ${rt.destination} (${rt.durationMinutes}분)`, from: fromC, to: toC });
        }
      }

      // 등록된 이동경로 좌표가 없으면 공항 → 호텔 → 미팅 순서로 자동 경로선 연결
      if (lines.length === 0 && nextPins.length >= 2) {
        const ordered = [
          ...nextPins.filter((p) => p.kind === 'airport'),
          ...nextPins.filter((p) => p.kind === 'hotel'),
          ...nextPins.filter((p) => p.kind === 'schedule'),
          ...nextPins.filter((p) => p.kind === 'restaurant'),
        ];
        for (let i = 0; i < ordered.length - 1; i++) {
          lines.push({
            label: `${ordered[i].title} → ${ordered[i + 1].title}`,
            from: [ordered[i].lat, ordered[i].lng],
            to: [ordered[i + 1].lat, ordered[i + 1].lng],
          });
        }
      }

      setPins(nextPins);
      setRouteLines(lines);
    } finally {
      setMapLoading(false);
    }
  };

  useEffect(() => {
    void loadWeather();
    void loadRate();
    void loadMapPoints();
  }, [
    bundle.trip.id,
    bundle.trip.destinationCountry,
    bundle.trip.destinationCity,
    bundle.flights.length,
    (bundle.hotels || []).length,
    bundle.routes.length,
    bundle.restaurants.length,
  ]);

  // Leaflet 지도 초기화 및 마커/이동경로 렌더링
  useEffect(() => {
    if (!mapContainerRef.current) return;
    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, { zoomControl: true }).setView(guide.defaultCoords, 12);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 18,
      }).addTo(map);
      layerGroupRef.current = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;
    }

    const map = mapInstanceRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    markerMapRef.current.clear();

    const boundsPoints: [number, number][] = [];

    for (const line of routeLines) {
      L.polyline([line.from, line.to], {
        color: '#2563eb',
        weight: 3.5,
        opacity: 0.75,
        dashArray: '8, 6',
      })
        .bindTooltip(line.label, { sticky: true })
        .addTo(group);
      boundsPoints.push(line.from, line.to);
    }

    for (const pin of pins) {
      const gUrl = buildGoogleMapSearchUrl(pin.searchQuery);
      const marker = L.marker([pin.lat, pin.lng], { icon: makePinIcon(pin.kind) })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.45;min-width:160px;">
            <strong style="color:#0f172a;">${pin.title}</strong><br/>
            <span style="color:#475569;">${pin.subtitle}</span><br/>
            <a href="${gUrl}" target="_blank" rel="noreferrer" style="color:#1d4ed8;font-weight:600;text-decoration:underline;">구글맵에서 열기 ↗</a>
          </div>`
        )
        .addTo(group);
      markerMapRef.current.set(pin.id, marker);
      boundsPoints.push([pin.lat, pin.lng]);
    }

    if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 13);
    } else if (boundsPoints.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [36, 36], maxZoom: 14 });
    }
    setTimeout(() => map.invalidateSize(), 150);
  }, [pins, routeLines]);

  useEffect(() => {
    return () => {
      mapInstanceRef.current?.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  const focusPin = (pin: MapPinItem) => {
    const map = mapInstanceRef.current;
    const marker = markerMapRef.current.get(pin.id);
    if (map && marker) {
      map.setView([pin.lat, pin.lng], 14, { animate: true });
      marker.openPopup();
    }
  };

  const curWeatherDesc = weather ? describeWeatherCode(weather.weatherCode) : null;

  return (
    <div className="space-y-4">
      {/* 1. 국가 국기 + 실시간 날씨 & 5일 예보 */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CountryFlag country={bundle.trip.destinationCountry} city={bundle.trip.destinationCity} size="lg" />
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                {bundle.trip.destinationCountry} {bundle.trip.destinationCity} 출장지 브리핑
              </h3>
              <div className="text-xs text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" /> {guide.timeDiffFromKst}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Plug className="w-3 h-3" /> {guide.voltagePlug}
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              void loadWeather();
              void loadMapPoints();
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${weatherLoading || mapLoading ? 'animate-spin' : ''}`} />
            날씨·지도 새로고침
          </button>
        </div>

        {/* 실시간 날씨 + 5일 예보 */}
        <div className="bg-gradient-to-r from-sky-50 to-blue-50 border border-sky-200 rounded-xl p-3.5">
          {weather && curWeatherDesc ? (
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="text-3xl leading-none">{curWeatherDesc.emoji}</div>
                <div>
                  <div className="text-xs font-bold text-sky-900 flex items-center gap-1.5">
                    <CloudSun className="w-3.5 h-3.5" />
                    {weather.locationLabel} 현재 날씨 ({weather.fetchedAt} 기준 · 무료 Open-Meteo)
                  </div>
                  <div className="flex items-baseline gap-2 mt-0.5">
                    <span className="text-2xl font-extrabold text-slate-900">{weather.currentTemp}°C</span>
                    <span className="text-xs font-semibold text-slate-700">{curWeatherDesc.label}</span>
                    <span className="text-[11px] text-slate-500">
                      체감 {weather.apparentTemp}°C · 풍속 {weather.windSpeedKmh}km/h
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-5 gap-1.5 text-center text-[11px]">
                {weather.daily.map((d) => {
                  const desc = describeWeatherCode(d.weatherCode);
                  return (
                    <div key={d.date} className="bg-white/85 rounded-lg px-2 py-1.5 border border-sky-100">
                      <div className="font-semibold text-slate-600">{d.date.slice(5)}</div>
                      <div className="text-base my-0.5">{desc.emoji}</div>
                      <div className="font-bold text-slate-900">
                        {d.tempMin}°/{d.tempMax}°
                      </div>
                      <div className="text-[10px] text-sky-700">강수 {d.precipProb}%</div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="text-xs text-sky-800">
              {weatherLoading ? '실시간 현지 날씨를 불러오는 중...' : '오프라인 상태이거나 날씨 정보를 불러올 수 없습니다.'}
            </div>
          )}
        </div>
      </div>

      {/* 2. 인터랙티브 출장 지도 (공항 · 호텔 · 일정 · 식당 · 이동경로) */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-blue-700" />
              출장 종합 지도 (공항 · 호텔 · 일정 · 식당 · 이동경로)
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              OpenStreetMap 기반 0원 무료 지도 · 마커나 아래 장소 카드를 클릭하면 위치로 이동합니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
            <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">✈ 공항</span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">🏨 호텔</span>
            <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800">📍 일정/미팅</span>
            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">🍽 식당</span>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">--- 이동경로</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-8 relative">
            <div
              ref={mapContainerRef}
              className="w-full h-[360px] rounded-xl border border-slate-200 overflow-hidden z-0"
            />
            {mapLoading && (
              <div className="absolute top-3 right-3 z-[400] bg-white/95 border border-slate-200 px-3 py-1 rounded-full text-[11px] font-semibold text-blue-700 shadow-sm">
                공항·호텔·경로 좌표 불러오는 중...
              </div>
            )}
          </div>

          {/* 지도 연동 장소 리스트 */}
          <div className="lg:col-span-4 space-y-2 max-h-[360px] overflow-y-auto text-xs">
            <div className="font-bold text-slate-700">지도에 표시된 위치 ({pins.length}곳)</div>
            {pins.map((pin) => (
              <div
                key={pin.id}
                onClick={() => focusPin(pin)}
                className="p-2.5 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 cursor-pointer transition space-y-0.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold text-slate-900 truncate">
                    {pin.kind === 'airport'
                      ? '✈ '
                      : pin.kind === 'hotel'
                        ? '🏨 '
                        : pin.kind === 'restaurant'
                          ? '🍽 '
                          : '📍 '}
                    {pin.title}
                  </span>
                  <a
                    href={buildGoogleMapSearchUrl(pin.searchQuery)}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="text-blue-700 hover:underline shrink-0"
                    title="구글맵 열기"
                  >
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="text-[11px] text-slate-500 truncate">{pin.subtitle}</div>
              </div>
            ))}

            {bundle.routes.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <div className="font-bold text-slate-700">주요 이동경로 ({bundle.routes.length}구간)</div>
                {bundle.routes.map((r) => (
                  <a
                    key={r.id}
                    href={buildGoogleMapDirectionsUrl(r.origin, r.destination, r.mode)}
                    target="_blank"
                    rel="noreferrer"
                    className="block p-2 rounded-lg bg-slate-50 hover:bg-blue-50 border border-slate-200 text-[11px]"
                  >
                    <div className="font-semibold text-blue-900">
                      {r.origin} → {r.destination}
                    </div>
                    <div className="text-slate-500">
                      약 {r.durationMinutes}분 · 클릭해 구글맵 길찾기 ↗
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. 주요 통화 · 현지 비즈니스 문화 · 생활 팁 가이드 */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
          <div className="font-bold text-slate-900 flex items-center gap-1.5 text-sm">
            <Coins className="w-4 h-4 text-amber-600" />
            주요 통화 · 결제 · 팁 문화
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5">
            <div className="font-bold text-amber-950">
              {guide.currencySymbol} {guide.currencyName}
            </div>
            {liveRate && <div className="text-[11px] text-amber-800 mt-0.5">{liveRate}</div>}
          </div>
          <div>
            <span className="font-semibold text-slate-700">결제 습관:</span>{' '}
            <span className="text-slate-600">{guide.paymentCulture}</span>
          </div>
          <div>
            <span className="font-semibold text-slate-700">팁 문화:</span>{' '}
            <span className="text-slate-600">{guide.tipCulture}</span>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
          <div className="font-bold text-slate-900 flex items-center gap-1.5 text-sm">
            <Handshake className="w-4 h-4 text-blue-700" />
            현지 비즈니스 문화 & 에티켓
          </div>
          <ul className="space-y-1.5 text-slate-600 list-disc pl-4">
            {guide.businessCulture.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
          <div className="font-bold text-slate-900 flex items-center gap-1.5 text-sm">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            현지 생활 팁 · 긴급 연락처
          </div>
          <ul className="space-y-1.5 text-slate-600 list-disc pl-4">
            {guide.culturalTips.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
          <div className="pt-2 border-t border-slate-100 flex items-start gap-1.5 text-rose-800 font-semibold">
            <PhoneCall className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{guide.emergencyNote}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
