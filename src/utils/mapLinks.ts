/**
 * 유료 지도 API 없이 100% 무료로 동작하는 외부 지도 앱 URL 딥링크 생성기
 */
export function buildGoogleMapSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function buildGoogleMapDirectionsUrl(origin: string, destination: string, mode?: string): string {
  const travelMode =
    mode === 'walk'
      ? 'walking'
      : mode === 'taxi' || mode === 'rental_car' || mode === 'shuttle'
        ? 'driving'
        : 'transit';
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&travelmode=${travelMode}`;
}

export function buildNaverMapSearchUrl(query: string): string {
  return `https://map.naver.com/p/search/${encodeURIComponent(query)}`;
}

export function buildKakaoMapSearchUrl(query: string): string {
  return `https://map.kakao.com/link/search/${encodeURIComponent(query)}`;
}
