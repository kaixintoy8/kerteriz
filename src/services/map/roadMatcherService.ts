import type { GpsPoint } from "../../domain/models/walkingModel"; // GPS nokta modelini alır

export interface MatchedRoadSegment { // Eşleşen yol parçasının veri yapısını tanımlar
  roadSegmentId: string;
  roadName?: string;
}

interface BackendRoadMatchResponse { // Backend yol eşleştirme yanıt tipini tanımlar
  matches?: Array<{
    roadSegmentId: string;
    roadName?: string;
  }>;
}

function getApiBaseUrl(): string | null { // Ortam değişkeninden API taban adresini okur
  const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

export async function matchPointToRoad(_point: GpsPoint): Promise<MatchedRoadSegment | null> { // Tarayıcı CORS engeline takılmadan tekil nokta eşleştirmesini güvenli döndürür
  return null;
}

export async function extractCrossedRoadsFromPoints( // GPS noktaları için varsa backend'e sorar, hata veya CORS durumunda sessizce boş dizi döner
  points: GpsPoint[]
): Promise<MatchedRoadSegment[]> {
  if (points.length === 0) {
    return [];
  }

  const apiBaseUrl = getApiBaseUrl();
  if (!apiBaseUrl) {
    return [];
  }

  try {
    const response = await fetch(`${apiBaseUrl}/api/roads/match-points`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        points: points.map((p) => ({
          id: p.id,
          sessionId: p.sessionId,
          latitude: p.latitude,
          longitude: p.longitude,
          timestamp: p.timestamp,
          accuracyMeters: p.accuracyMeters,
        })),
      }),
    });

    if (!response.ok) {
      return [];
    }

    const data = (await response.json()) as BackendRoadMatchResponse;
    if (!Array.isArray(data.matches)) {
      return [];
    }

    return data.matches
      .filter((m) => Boolean(m.roadSegmentId))
      .map((m) => ({
        roadSegmentId: m.roadSegmentId.trim(),
        roadName: m.roadName?.trim() || undefined,
      }));
  } catch {
    return [];
  }
}