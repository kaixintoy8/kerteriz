import type { GpsPoint } from "../../domain/models/walkingModel";

export interface MatchedRoadSegment {
  roadSegmentId: string;
  roadName?: string;
}

interface NominatimAddress {
  road?: string;
  pedestrian?: string;
  footway?: string;
  path?: string;
  cycleway?: string;
  street?: string;
  residential?: string;
}

interface NominatimReverseResponse {
  address?: NominatimAddress;
}

interface BackendRoadMatchResponse {
  matches?: Array<{
    roadSegmentId: string;
    roadName?: string;
  }>;
}

const cachedRoadsByKey: Record<string, MatchedRoadSegment | null> = {};

function buildCacheKey(latitude: number, longitude: number): string {
  return `${latitude.toFixed(4)}_${longitude.toFixed(4)}`;
}

function normalizeRoadSegmentId(roadName: string): string {
  const slug = roadName
    .toLocaleLowerCase("tr-TR")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  return `road_${slug || "unnamed"}`;
}

function getApiBaseUrl(): string | null {
  const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

async function matchPointsViaBackend(
  baseUrl: string,
  points: GpsPoint[]
): Promise<MatchedRoadSegment[] | null> {
  try {
    const response = await fetch(`${baseUrl}/api/roads/match-points`, {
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
      return null;
    }

    const data = (await response.json()) as BackendRoadMatchResponse;
    if (!Array.isArray(data.matches)) {
      return null;
    }

    const matches: MatchedRoadSegment[] = [];
    for (const m of data.matches) {
      if (!m.roadSegmentId) continue;
      const cleanName = m.roadName?.trim();
      matches.push({
        roadSegmentId: m.roadSegmentId,
        roadName: cleanName || undefined,
      });
    }

    return matches;
  } catch {
    return null;
  }
}

export async function matchPointToRoad(point: GpsPoint): Promise<MatchedRoadSegment | null> {
  const cacheKey = buildCacheKey(point.latitude, point.longitude);
  if (Object.prototype.hasOwnProperty.call(cachedRoadsByKey, cacheKey)) {
    return cachedRoadsByKey[cacheKey];
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      point.latitude
    )}&lon=${encodeURIComponent(point.longitude)}&zoom=17&addressdetails=1`;

    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      cachedRoadsByKey[cacheKey] = null;
      return null;
    }

    const data = (await response.json()) as NominatimReverseResponse;
    const addr = data.address;

    const roadName =
      addr?.road ??
      addr?.pedestrian ??
      addr?.footway ??
      addr?.path ??
      addr?.cycleway ??
      addr?.street ??
      addr?.residential;

    if (!roadName || !roadName.trim()) {
      cachedRoadsByKey[cacheKey] = null;
      return null;
    }

    const cleanName = roadName.trim();
    const matched: MatchedRoadSegment = {
      roadSegmentId: normalizeRoadSegmentId(cleanName),
      roadName: cleanName,
    };

    cachedRoadsByKey[cacheKey] = matched;
    return matched;
  } catch {
    cachedRoadsByKey[cacheKey] = null;
    return null;
  }
}

export async function extractCrossedRoadsFromPoints(
  points: GpsPoint[]
): Promise<MatchedRoadSegment[]> {
  if (points.length === 0) {
    return [];
  }

  const apiBaseUrl = getApiBaseUrl();
  if (apiBaseUrl) {
    const backendMatches = await matchPointsViaBackend(apiBaseUrl, points);
    if (backendMatches && backendMatches.length > 0) {
      return backendMatches;
    }
  }

  const results: MatchedRoadSegment[] = [];

  for (const point of points) {
    const matched = await matchPointToRoad(point);
    if (matched) {
      results.push(matched);
    }
  }

  return results;
}