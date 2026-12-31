import type { GpsPoint } from "../models/walkingModel";

const EARTH_RADIUS_METERS = 6_371_000;
export const MAX_ACCEPTED_ACCURACY_METERS = 25;
export const MAX_WALKING_SPEED_MPS = 4.5;
export const MAX_SINGLE_STEP_METERS = 150;
export const MIN_STEP_METERS = 3;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

export function isValidGpsPoint(
  point: GpsPoint,
  maxAccuracyMeters: number = MAX_ACCEPTED_ACCURACY_METERS
): boolean {
  const validCoords =
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    point.latitude >= -90 &&
    point.latitude <= 90 &&
    point.longitude >= -180 &&
    point.longitude <= 180;

  const validAccuracy =
    Number.isFinite(point.accuracyMeters) &&
    point.accuracyMeters > 0 &&
    point.accuracyMeters <= maxAccuracyMeters;

  const validTime = Number.isFinite(Date.parse(point.timestamp));

  return validCoords && validAccuracy && validTime;
}

export function isReasonableStep(previousPoint: GpsPoint, currentPoint: GpsPoint): boolean {
  const elapsedMs = Date.parse(currentPoint.timestamp) - Date.parse(previousPoint.timestamp);
  if (elapsedMs <= 0) {
    return false;
  }

  const distanceMeters = calculateDistanceMeters(
    previousPoint.latitude,
    previousPoint.longitude,
    currentPoint.latitude,
    currentPoint.longitude
  );

  if (distanceMeters > MAX_SINGLE_STEP_METERS) {
    return false;
  }

  const speedMps = distanceMeters / (elapsedMs / 1000);
  return speedMps <= MAX_WALKING_SPEED_MPS;
}

function isSpikeOutlier(prev: GpsPoint, curr: GpsPoint, next: GpsPoint): boolean {
  const prevToCurr = calculateDistanceMeters(
    prev.latitude,
    prev.longitude,
    curr.latitude,
    curr.longitude
  );
  const currToNext = calculateDistanceMeters(
    curr.latitude,
    curr.longitude,
    next.latitude,
    next.longitude
  );
  const prevToNext = calculateDistanceMeters(
    prev.latitude,
    prev.longitude,
    next.latitude,
    next.longitude
  );

  return prevToCurr > 45 && currToNext > 45 && prevToNext < 25;
}

export function filterGpsPoints(points: GpsPoint[]): GpsPoint[] {
  const validSorted = [...points]
    .filter((pt) => isValidGpsPoint(pt))
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  const accepted: GpsPoint[] = [];

  for (let i = 0; i < validSorted.length; i++) {
    const point = validSorted[i];
    const lastAccepted = accepted[accepted.length - 1];

    if (lastAccepted && !isReasonableStep(lastAccepted, point)) {
      continue;
    }

    const nextPoint = validSorted[i + 1];
    if (lastAccepted && nextPoint && isSpikeOutlier(lastAccepted, point, nextPoint)) {
      continue;
    }

    accepted.push(point);
  }

  return accepted;
}

export function calculateTotalWalkingDistanceMeters(points: GpsPoint[]): number {
  const cleanPoints = filterGpsPoints(points);

  if (cleanPoints.length < 2) {
    return 0;
  }

  let totalMeters = 0;
  let anchor = cleanPoints[0];
  let previous = cleanPoints[0];

  for (let i = 1; i < cleanPoints.length; i++) {
    const current = cleanPoints[i];

    const elapsedSeconds =
      (Date.parse(current.timestamp) - Date.parse(previous.timestamp)) / 1000;

    // Uzun GPS kesintilerinde aradaki mesafeyi yürünmüş kabul etme.
    if (
      elapsedSeconds <= 0 ||
      elapsedSeconds > 10 ||
      !isReasonableStep(previous, current)
    ) {
      anchor = current;
      previous = current;
      continue;
    }

    previous = current;

    // Küçük adımları silmek yerine hareketi biriktir.
    const accumulatedMovement = calculateDistanceMeters(
      anchor.latitude,
      anchor.longitude,
      current.latitude,
      current.longitude
    );

    if (accumulatedMovement >= MIN_STEP_METERS) {
      totalMeters += accumulatedMovement;
      anchor = current;
    }
  }

  return totalMeters;
}
