import type { GpsPoint, RoadSegmentVisit, WalkingSession } from "../../domain/models/walkingModel";

export interface SyncQueueItem {
  id: string;
  entityType: "session" | "gps_batch" | "road_visits";
  entityId: string;
  createdAt: string;
  retryCount: number;
}

export interface KerterizLocalState {
  sessions: WalkingSession[];
  pointsBySessionId: Record<string, GpsPoint[]>;
  roadVisits: RoadSegmentVisit[];
  syncQueue: SyncQueueItem[];
}

const STORAGE_KEY = "kerteriz_local_state_v1";

const DEFAULT_STATE: KerterizLocalState = {
  sessions: [],
  pointsBySessionId: {},
  roadVisits: [],
  syncQueue: [],
};

export function loadLocalState(): KerterizLocalState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_STATE };
    }
    const parsed = JSON.parse(raw) as Partial<KerterizLocalState>;
    return {
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      pointsBySessionId:
        parsed.pointsBySessionId && typeof parsed.pointsBySessionId === "object"
          ? parsed.pointsBySessionId
          : {},
      roadVisits: Array.isArray(parsed.roadVisits) ? parsed.roadVisits : [],
      syncQueue: Array.isArray(parsed.syncQueue) ? parsed.syncQueue : [],
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function saveLocalState(state: KerterizLocalState): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function enqueueSyncItem(
  state: KerterizLocalState,
  item: Omit<SyncQueueItem, "retryCount">
): KerterizLocalState {
  return {
    ...state,
    syncQueue: [...state.syncQueue, { ...item, retryCount: 0 }],
  };
}