import type { KerterizLocalState, SyncQueueItem } from "../../data/local/localStorageStore";

export interface SyncPushPayload {
  item: SyncQueueItem;
  session: KerterizLocalState["sessions"][number] | null;
  points: KerterizLocalState["pointsBySessionId"][string];
  roadVisits: KerterizLocalState["roadVisits"];
}

export type SyncPushHandler = (payload: SyncPushPayload) => Promise<boolean>;

export interface ProcessSyncQueueResult {
  nextState: KerterizLocalState;
  syncedCount: number;
  failedCount: number;
}

function getApiBaseUrl(): string | null {
  const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

export function createBackendPushHandler(
  userId: string,
  token?: string
): SyncPushHandler {
  return async ({ item, session, points, roadVisits }) => {
    const baseUrl = getApiBaseUrl();
    if (!baseUrl) {
      return false;
    }

    const response = await fetch(`${baseUrl}/api/sessions/sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        idempotencyKey: item.id,
        userId: session?.userId ?? userId,
        session,
        points,
      matchedRoads: roadVisits
        .filter((r) => session?.matchedRoadIds?.includes(r.roadSegmentId))
        .map((r) => ({
          roadSegmentId: r.roadSegmentId,
          roadName: r.roadName,
        })),
      }),
    });

    return response.ok;
  };
}

export async function processSyncQueue(
  state: KerterizLocalState,
  pushHandler?: SyncPushHandler
): Promise<ProcessSyncQueueResult> {
  if (state.syncQueue.length === 0) {
    return {
      nextState: state,
      syncedCount: 0,
      failedCount: 0,
    };
  }

  const remainingQueue: SyncQueueItem[] = [];
  const syncedSessionIds = new Set<string>();
  let syncedCount = 0;
  let failedCount = 0;

  for (const item of state.syncQueue) {
    const matchedSession =
      item.entityType === "session"
        ? state.sessions.find((s) => s.id === item.entityId) ?? null
        : null;

    const sessionPoints =
      item.entityType === "session" ? state.pointsBySessionId[item.entityId] ?? [] : [];

    try {
      const ok = pushHandler
        ? await pushHandler({
            item,
            session: matchedSession,
            points: sessionPoints,
            roadVisits: state.roadVisits,
          })
        : true;

      if (ok) {
        syncedCount += 1;
        if (item.entityType === "session") {
          syncedSessionIds.add(item.entityId);
        }
      } else {
        failedCount += 1;
        remainingQueue.push({
          ...item,
          retryCount: item.retryCount + 1,
        });
      }
    } catch {
      failedCount += 1;
      remainingQueue.push({
        ...item,
        retryCount: item.retryCount + 1,
      });
    }
  }

  const updatedSessions = state.sessions.map((session) =>
    syncedSessionIds.has(session.id) ? { ...session, synced: true } : session
  );

  return {
    nextState: {
      ...state,
      sessions: updatedSessions,
      syncQueue: remainingQueue,
    },
    syncedCount,
    failedCount,
  };
}