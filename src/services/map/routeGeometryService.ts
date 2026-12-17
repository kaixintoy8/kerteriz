import type { GpsPoint } from "../../domain/models/walkingModel";

interface OsrmRouteResponse {
  code?: string;
  routes?: Array<{
    geometry?: {
      coordinates?: Array<[number, number]>;
    };
  }>;
}

export async function snapRoutePointsToRoads(points: GpsPoint[]): Promise<GpsPoint[]> {
  if (points.length < 2) {
    return points;
  }

  // OSRM URL uzunluk sınırını aşmamak için en fazla 40 nokta örnekle
  const sampled: GpsPoint[] = [];
  const step = Math.max(1, Math.ceil(points.length / 40));
  for (let i = 0; i < points.length; i += step) {
    sampled.push(points[i]);
  }
  const lastPoint = points[points.length - 1];
  if (sampled[sampled.length - 1]?.id !== lastPoint.id) {
    sampled.push(lastPoint);
  }

  const coordsParam = sampled
    .map((p) => `${p.longitude.toFixed(6)},${p.latitude.toFixed(6)}`)
    .join(";");

  try {
    const url = `https://router.project-osrm.org/route/v1/foot/${coordsParam}?overview=full&geometries=geojson`;
    const response = await fetch(url);
    if (!response.ok) {
      return points;
    }

    const data = (await response.json()) as OsrmRouteResponse;
    const coords = data.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) {
      return points;
    }

    const baseTs = points[0].timestamp;
    const baseAcc = points[0].accuracyMeters;
    const sessionId = points[0].sessionId;

    return coords.map(([lon, lat], idx) => ({
      id: `${sessionId}_snapped_${idx}`,
      sessionId,
      latitude: lat,
      longitude: lon,
      timestamp: baseTs,
      accuracyMeters: baseAcc,
    }));
  } catch {
    return points;
  }
}