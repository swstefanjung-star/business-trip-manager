import { AIRPORT_COORDS, CITY_COORDS, resolveCountryGuide } from './countryGuide';

export interface DailyForecast {
  date: string;
  tempMin: number;
  tempMax: number;
  weatherCode: number;
  precipProb: number;
}

export interface DestinationWeather {
  locationLabel: string;
  lat: number;
  lng: number;
  currentTemp: number;
  apparentTemp: number;
  windSpeedKmh: number;
  weatherCode: number;
  daily: DailyForecast[];
  fetchedAt: string;
}

export function describeWeatherCode(code: number): { label: string; emoji: string } {
  if (code === 0) return { label: '맑음', emoji: '☀️' };
  if (code <= 3) return { label: '구름 조금/흐림', emoji: '⛅' };
  if (code <= 48) return { label: '안개', emoji: '🌫️' };
  if (code <= 57) return { label: '이슬비', emoji: '🌦️' };
  if (code <= 67) return { label: '비', emoji: '🌧️' };
  if (code <= 77) return { label: '눈', emoji: '❄️' };
  if (code <= 82) return { label: '소나기', emoji: '🌦️' };
  if (code <= 86) return { label: '눈보라', emoji: '🌨️' };
  if (code >= 95) return { label: '뇌우', emoji: '⛈️' };
  return { label: '보통', emoji: '🌤️' };
}

/**
 * 100% 무료 Open-Meteo Geocoding + 내장 주요 도시 좌표 폴백
 */
export async function resolveCityCoords(
  country: string,
  city: string
): Promise<{ lat: number; lng: number; label: string }> {
  const cleanCity = (city || '').trim();
  if (cleanCity && CITY_COORDS[cleanCity]) {
    const hit = CITY_COORDS[cleanCity];
    return { lat: hit.lat, lng: hit.lng, label: cleanCity };
  }

  const query = cleanCity || country || 'Seoul';
  try {
    const res = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=ko&format=json`
    );
    if (res.ok) {
      const data = (await res.json()) as {
        results?: { latitude: number; longitude: number; name: string }[];
      };
      if (data.results && data.results[0]) {
        return {
          lat: data.results[0].latitude,
          lng: data.results[0].longitude,
          label: data.results[0].name || query,
        };
      }
    }
  } catch {
    // fallback below
  }

  const guide = resolveCountryGuide(country, city);
  return { lat: guide.defaultCoords[0], lng: guide.defaultCoords[1], label: cleanCity || guide.nameKr };
}

/**
 * 100% 무료 Open-Meteo 실시간 날씨 & 5일 예보 (API 키·카드 등록 불필요)
 */
export async function fetchFreeDestinationWeather(
  country: string,
  city: string
): Promise<DestinationWeather | null> {
  try {
    const loc = await resolveCityCoords(country, city);
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lng}` +
      `&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
      `&timezone=auto&forecast_days=5`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      current?: {
        temperature_2m: number;
        apparent_temperature: number;
        weather_code: number;
        wind_speed_10m: number;
      };
      daily?: {
        time: string[];
        temperature_2m_min: number[];
        temperature_2m_max: number[];
        weather_code: number[];
        precipitation_probability_max: number[];
      };
    };

    if (!data.current) return null;

    const daily: DailyForecast[] = (data.daily?.time || []).map((date, idx) => ({
      date,
      tempMin: Math.round(data.daily!.temperature_2m_min[idx] ?? 0),
      tempMax: Math.round(data.daily!.temperature_2m_max[idx] ?? 0),
      weatherCode: data.daily!.weather_code[idx] ?? 0,
      precipProb: data.daily!.precipitation_probability_max?.[idx] ?? 0,
    }));

    return {
      locationLabel: loc.label,
      lat: loc.lat,
      lng: loc.lng,
      currentTemp: Math.round(data.current.temperature_2m),
      apparentTemp: Math.round(data.current.apparent_temperature),
      windSpeedKmh: Math.round(data.current.wind_speed_10m),
      weatherCode: data.current.weather_code,
      daily,
      fetchedAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
    };
  } catch {
    return null;
  }
}

const geoCache = new Map<string, [number, number] | null>();

/**
 * 호텔/장소/공항 주소 무료 지오코딩 (내장 공항·도시 사전 + Nominatim OSM 무료 API)
 */
export async function geocodePlaceFree(
  query: string,
  cityHint: string,
  countryHint: string
): Promise<[number, number] | null> {
  const q = (query || '').trim();
  if (!q) return null;

  // 1. 공항 3자리 코드 즉시 매칭
  const codeMatch = q.toUpperCase().match(/\b([A-Z]{3})\b/);
  if (codeMatch && AIRPORT_COORDS[codeMatch[1]]) {
    const ap = AIRPORT_COORDS[codeMatch[1]];
    return [ap.lat, ap.lng];
  }

  // 2. 한글 공항 키워드 즉시 매칭
  if (q.includes('하네다')) return [AIRPORT_COORDS.HND.lat, AIRPORT_COORDS.HND.lng];
  if (q.includes('나리타')) return [AIRPORT_COORDS.NRT.lat, AIRPORT_COORDS.NRT.lng];
  if (q.includes('인천') && q.includes('공항')) return [AIRPORT_COORDS.ICN.lat, AIRPORT_COORDS.ICN.lng];
  if (q.includes('김포') && q.includes('공항')) return [AIRPORT_COORDS.GMP.lat, AIRPORT_COORDS.GMP.lng];
  if (q.includes('간사이')) return [AIRPORT_COORDS.KIX.lat, AIRPORT_COORDS.KIX.lng];

  const cacheKey = `${q}|${cityHint}|${countryHint}`.toLowerCase();
  if (geoCache.has(cacheKey)) return geoCache.get(cacheKey) || null;

  const fullQuery = cityHint && !q.toLowerCase().includes(cityHint.toLowerCase()) ? `${q}, ${cityHint}` : q;
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(fullQuery)}`,
      { headers: { 'Accept-Language': 'ko,en' } }
    );
    if (res.ok) {
      const arr = (await res.json()) as { lat: string; lon: string }[];
      if (arr && arr[0]) {
        const coords: [number, number] = [Number(arr[0].lat), Number(arr[0].lon)];
        geoCache.set(cacheKey, coords);
        return coords;
      }
    }
  } catch {
    // ignore network/rate limits
  }

  geoCache.set(cacheKey, null);
  return null;
}
