import type { GpsPoint, RoadSegmentVisit } from "../../domain/models/walkingModel";

export interface UserRoadRecord extends RoadSegmentVisit {
  userId: string;
  lastSessionId?: string;
  points?: GpsPoint[];
  updatedAt?: string;
}

interface RoadsListApiResponse {
  ok?: boolean;
  roads?: UserRoadRecord[];
  items?: UserRoadRecord[];
  error?: {
    message?: string;
  };
}

function getApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (!raw) {
    throw new Error("VITE_API_BASE_URL tanımlı değil. Lütfen .env dosyasını kontrol edin.");
  }
  return raw.replace(/\/+$/, "");
}

export async function fetchUserRoads(userId: string): Promise<UserRoadRecord[]> {
  const cleanUserId = userId.trim();
  if (!cleanUserId) {
    throw new Error("Geçerli bir kullanıcı kimliği (userId) gerekli.");
  }

  const baseUrl = getApiBaseUrl();
  const response = await fetch(
    `${baseUrl}/api/roads?userId=${encodeURIComponent(cleanUserId)}`,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    }
  );

  const data = (await response.json().catch(() => ({}))) as RoadsListApiResponse;
  if (!response.ok || data.ok === false) {
    throw new Error(data.error?.message ?? "Kullanıcı yol kayıtları alınamadı.");
  }

  const list = Array.isArray(data.roads)
    ? data.roads
    : Array.isArray(data.items)
      ? data.items
      : [];

  return list.map((item) => ({
    roadSegmentId: item.roadSegmentId,
    roadName: item.roadName,
    sessionCount: typeof item.sessionCount === "number" ? item.sessionCount : 1,
    userId: item.userId ?? cleanUserId,
    lastSessionId: item.lastSessionId,
    points: Array.isArray(item.points) ? item.points : undefined,
    updatedAt: item.updatedAt,
  }));
}

export async function upsertUserRoad(
  userId: string,
  visit: RoadSegmentVisit,
  options?: { sessionId?: string; points?: GpsPoint[] }
): Promise<void> {
  const cleanUserId = userId.trim();
  const cleanRoadSegmentId = visit.roadSegmentId.trim();

  if (!cleanUserId) {
    throw new Error("Geçerli bir kullanıcı kimliği (userId) gerekli.");
  }
  if (!cleanRoadSegmentId) {
    throw new Error("Geçerli bir yol/rota kimliği (roadSegmentId) gerekli.");
  }

  const baseUrl = getApiBaseUrl();
  const payload: UserRoadRecord = {
    userId: cleanUserId,
    roadSegmentId: cleanRoadSegmentId,
    roadName: visit.roadName,
    sessionCount: visit.sessionCount,
    lastSessionId: options?.sessionId,
    points: options?.points,
    updatedAt: new Date().toISOString(),
  };

  const response = await fetch(`${baseUrl}/api/roads/upsert`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: { message?: string };
  };

  if (!response.ok || data.ok === false) {
    throw new Error(data.error?.message ?? "Yol kaydı güncellenemedi.");
  }
}