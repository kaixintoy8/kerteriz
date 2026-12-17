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

const STORAGE_KEY_PREFIX = "kerteriz_local_state_v1";
const LEGACY_SHARED_KEY = "kerteriz_local_state_v1";

export function createEmptyLocalState(): KerterizLocalState {
  return {
    sessions: [],
    pointsBySessionId: {},
    roadVisits: [],
    syncQueue: [],
  };
}

function resolveStorageKey(userId?: string | null): string {
  const normalized = userId?.trim();
  return normalized ? `${STORAGE_KEY_PREFIX}_${normalized}` : `${STORAGE_KEY_PREFIX}_anonymous`;
}

export function clearLegacySharedLocalState(): void {
  try {
    window.localStorage.removeItem(LEGACY_SHARED_KEY);
  } catch {
    // Depolama erişim hatalarını yoksay
  }
}

export function loadLocalState(userId?: string | null): KerterizLocalState {
  try {
    const raw = window.localStorage.getItem(resolveStorageKey(userId));
    if (!raw) {
      return createEmptyLocalState();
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
    return createEmptyLocalState();
  }
}

export function saveLocalState(state: KerterizLocalState, userId?: string | null): void {
  try {
    window.localStorage.setItem(resolveStorageKey(userId), JSON.stringify(state));
  } catch {
    // Depolama erişim hatalarını yoksay
  }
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
