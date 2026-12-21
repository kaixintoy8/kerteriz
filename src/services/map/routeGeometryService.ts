import type { GpsPoint } from "../../domain/models/walkingModel";
import {
  calculateTotalWalkingDistanceMeters,
  filterGpsPoints,
} from "../../domain/rules/gpsRules";

interface OsrmRouteResponse {
  code?: string;
  routes?: Array<{
    geometry?: {
      coordinates?: Array<[number, number]>;
    };
  }>;
}

const MIN_POINTS_FOR_SNAP = 3;
const MIN_DISTANCE_METERS_FOR_SNAP = 35;
const MAX_SAMPLED_POINTS = 25;

export async function snapRoutePointsToRoads(points: GpsPoint[]): Promise<GpsPoint[]> {
  if (points.length < MIN_POINTS_FOR_SNAP) {
    return points;
  }

  const cleanPoints = filterGpsPoints(points);
  if (cleanPoints.length < MIN_POINTS_FOR_SNAP) {
    return cleanPoints.length >= 2 ? cleanPoints : points;
  }

  const totalCleanDistance = calculateTotalWalkingDistanceMeters(cleanPoints);
  if (totalCleanDistance < MIN_DISTANCE_METERS_FOR_SNAP) {
    return cleanPoints;
  }

  const sampled: GpsPoint[] = [];
  const step = Math.max(1, Math.ceil(cleanPoints.length / MAX_SAMPLED_POINTS));
  for (let i = 0; i < cleanPoints.length; i += step) {
    sampled.push(cleanPoints[i]);
  }
  const lastPoint = cleanPoints[cleanPoints.length - 1];
  if (sampled[sampled.length - 1]?.id !== lastPoint.id) {
    sampled.push(lastPoint);
  }

  const coordsParam = sampled
    .map((p) => `${p.longitude.toFixed(6)},${p.latitude.toFixed(6)}`)
    .join(";");

  try {
    const url = `https://router.project-osrm.org/route/v1/foot/${coordsParam}?overview=full&geometries=geojson`;
    const response = await fetch(url, {
      signal: AbortSignal.timeout?.(6000),
    });
    if (!response.ok) {
      return cleanPoints;
    }

    const data = (await response.json()) as OsrmRouteResponse;
    const coords = data.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) {
      return cleanPoints;
    }

    const baseTs = cleanPoints[0].timestamp;
    const baseAcc = cleanPoints[0].accuracyMeters;
    const sessionId = cleanPoints[0].sessionId;

    return coords.map(([lon, lat], idx) => ({
      id: `${sessionId}_snapped_${idx}`,
      sessionId,
      latitude: lat,
      longitude: lon,
      timestamp: baseTs,
      accuracyMeters: baseAcc,
    }));
  } catch {
    return cleanPoints;
  }
}