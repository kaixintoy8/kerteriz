export type SessionStatus = "idle" | "active" | "paused" | "completed";

export interface GpsPoint {
  id: string;
  sessionId: string;
  latitude: number;
  longitude: number;
  timestamp: string;
  accuracyMeters: number;
}

export interface WalkingSession {
  id: string;
  title?: string;
  userId: string;
  status: SessionStatus;
  startedAt: string;
  endedAt?: string;
  distanceMeters: number;
  durationSeconds: number;
  city?: string;
  synced: boolean;
  matchedRoadIds?: string[];
}

export interface RoadSegmentVisit {
  roadSegmentId: string;
  roadName?: string;
  sessionCount: number;
}
