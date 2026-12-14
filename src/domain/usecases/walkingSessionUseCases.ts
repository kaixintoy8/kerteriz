import type { GpsPoint, RoadSegmentVisit, WalkingSession } from "../models/walkingModel";
import { calculateTotalWalkingDistanceMeters, filterGpsPoints } from "../rules/gpsRules";
import { deduplicateSessionRoadSegments, getRoadVisualState, type RoadVisualState } from "../rules/roadRules";

export function startWalkingSession(params: {
  id: string;
  userId: string;
  startedAt: string;
  city?: string;
}): WalkingSession {
  return {
    id: params.id,
    userId: params.userId,
    status: "active",
    startedAt: params.startedAt,
    distanceMeters: 0,
    durationSeconds: 0,
    city: params.city,
    synced: false,
  };
}

export function pauseWalkingSession(session: WalkingSession): WalkingSession {
  if (session.status !== "active") {
    return session;
  }
  return {
    ...session,
    status: "paused",
  };
}

export function resumeWalkingSession(session: WalkingSession): WalkingSession {
  if (session.status !== "paused") {
    return session;
  }
  return {
    ...session,
    status: "active",
  };
}

export function finishWalkingSession(params: {
  session: WalkingSession;
  rawPoints: GpsPoint[];
  endedAt: string;
  activeDurationSeconds: number;
}): {
  session: WalkingSession;
  cleanPoints: GpsPoint[];
} {
  const cleanPoints = filterGpsPoints(params.rawPoints);
  const distanceMeters = calculateTotalWalkingDistanceMeters(cleanPoints);

  return {
    session: {
      ...params.session,
      status: "completed",
      endedAt: params.endedAt,
      distanceMeters,
      durationSeconds: Math.max(0, Math.floor(params.activeDurationSeconds)),
      synced: false,
    },
    cleanPoints,
  };
}

export interface ColoredRoadSegment extends RoadSegmentVisit {
  visual: RoadVisualState;
}

export function mergeSessionRoadVisits(params: {
  existingVisits: RoadSegmentVisit[];
  crossedRoadSegmentsInSession: Array<{ roadSegmentId: string; roadName?: string }>;
}): ColoredRoadSegment[] {
  const uniqueIds = deduplicateSessionRoadSegments(
    params.crossedRoadSegmentsInSession.map((item) => item.roadSegmentId)
  );

  const nameById = new Map<string, string | undefined>();
  for (const item of params.crossedRoadSegmentsInSession) {
    if (item.roadName && !nameById.has(item.roadSegmentId)) {
      nameById.set(item.roadSegmentId, item.roadName);
    }
  }

  const visitMap = new Map<string, RoadSegmentVisit>();
  for (const visit of params.existingVisits) {
    visitMap.set(visit.roadSegmentId, { ...visit });
  }

  for (const segmentId of uniqueIds) {
    const prev = visitMap.get(segmentId);
    if (prev) {
      visitMap.set(segmentId, {
        ...prev,
        roadName: prev.roadName ?? nameById.get(segmentId),
        sessionCount: prev.sessionCount + 1,
      });
    } else {
      visitMap.set(segmentId, {
        roadSegmentId: segmentId,
        roadName: nameById.get(segmentId),
        sessionCount: 1,
      });
    }
  }

  return Array.from(visitMap.values()).map((visit) => ({
    ...visit,
    visual: getRoadVisualState(visit.sessionCount),
  }));
}