import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { GpsPoint, RoadSegmentVisit, WalkingSession } from "./domain/models/walkingModel";
import { calculateTotalWalkingDistanceMeters, filterGpsPoints } from "./domain/rules/gpsRules";
import { getRoadVisualState } from "./domain/rules/roadRules";
import { createBackendPushHandler, processSyncQueue } from "./services/sync/syncQueueService";
import {
  finishWalkingSession,
  mergeSessionRoadVisits,
  pauseWalkingSession,
  resumeWalkingSession,
  startWalkingSession,
  type ColoredRoadSegment,
} from "./domain/usecases/walkingSessionUseCases";
import {
  clearLegacySharedLocalState,
  createEmptyLocalState,
  enqueueSyncItem,
  loadLocalState,
  saveLocalState,
  type KerterizLocalState,
} from "./data/local/localStorageStore";
import { isGeolocationSupported, watchWalkingLocation } from "./services/location/browserLocationService";
import {
  LeafletMapAdapter,
  type CurrentLocationMarkerInput,
  type RoutePolylineInput,
  type RoadGeometryInput,
} from "./services/map/leafletMapAdapter";
import {
  getStoredAuthSession,
  logoutUser,
  type AuthUserSession,
} from "./services/auth/authService";
import "./styles/kerteriz-theme.css";
import { AuthScreen } from "./presentation/components/AuthScreen";
import TurkeyDiscoveryMap from "./presentation/components/TurkeyDiscoveryMap";

type AvatarKey = "woman_1" | "woman_2" | "man_1" | "man_2";


interface RoadGeometry {
  roadSegmentId: string;
  roadName?: string;
  geometry:
    | {
        type: "LineString";
        coordinates: number[][];
      }
    | {
        type: "MultiLineString";
        coordinates: number[][][];
      };
}

interface BackendSessionsResponse {
  ok?: boolean;
  sessions?: WalkingSession[];
  roadVisits?: RoadSegmentVisit[];
  roadGeometries?: RoadGeometry[];
  pointsBySessionId?: Record<string, GpsPoint[]>;
}

function getValidRoadName(roadName?: string): string | undefined {
  const name = roadName?.normalize("NFC").trim().replace(/\s+/g, " ");
  if (!name) return undefined;
  if (/^(gps|osm|legacy)\s*:/i.test(name)) return undefined;
  return name;
}

function isUnnamedRoad(roadName?: string): boolean {
  const normalizedName = getValidRoadName(roadName)?.toLocaleLowerCase("tr-TR");
  return !normalizedName || normalizedName.startsWith("isimsiz") || normalizedName.startsWith("road_");
}

function getRoadDisplayName(roadName?: string): string {
  return getValidRoadName(roadName) ?? "İsimsiz yol";
}

const AVATAR_MAP: Record<AvatarKey, string> = {
  woman_1: "/illustrations/woman_explorer_1.png",
  woman_2: "/illustrations/woman_explorer_2.png",
  man_1: "/illustrations/man_explorer_1.png",
  man_2: "/illustrations/man_explorer_2.png",
};

const AVATAR_STORAGE_KEY = "kerteriz_selected_avatar_v1";
type AppPage = "home" | "roads" | "history" | "profile";

function loadStoredAvatar(): AvatarKey {
  if (typeof window === "undefined") return "woman_1";
  const raw = window.localStorage.getItem(AVATAR_STORAGE_KEY);
  if (raw === "woman_1" || raw === "woman_2" || raw === "man_1" || raw === "man_2") {
    return raw;
  }
  return "woman_1";
}

function formatDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatSessionDate(isoString?: string): string {
  if (!isoString) return "-";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  return date.toLocaleDateString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatSessionTime(isoString?: string): string {
  if (!isoString) return "-";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  return date.toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatSessionDistance(meters: number): string {
  return meters >= 1000
    ? `${(meters / 1000).toFixed(2).replace(".", ",")} km`
    : `${Math.round(meters)} m`;
}

function formatShortDuration(totalSeconds: number): string {
  const minutes = Math.floor(Math.max(0, totalSeconds) / 60);
  return `${minutes} dk`;
}
function calculateDistanceBetweenCoordinates(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const earthRadius = 6371000;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

  const latDifference = toRadians(lat2 - lat1);
  const lonDifference = toRadians(lon2 - lon1);

  const a =
    Math.sin(latDifference / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(lonDifference / 2) ** 2;

  return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function App() {
  const [selectedAvatar, setSelectedAvatar] = useState<AvatarKey>(() => loadStoredAvatar());
  const [selectedRoadId, setSelectedRoadId] = useState<string | null>(null);
  const [roadSubTab, setRoadSubTab] = useState<"named" | "unnamed">("named");
  const [showUnnamedRoads, setShowUnnamedRoads] = useState(false);
  const [activePage, setActivePage] = useState<AppPage>("home");
  const [selectedHomeRouteId, setSelectedHomeRouteId] = useState<string | null>(null);
  const [selectedHistorySessionId, setSelectedHistorySessionId] = useState<string | null>(null);
  const [userSession, setUserSession] = useState<AuthUserSession | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [localState, setLocalState] = useState<KerterizLocalState>(() => createEmptyLocalState());
  const [roadGeometries, setRoadGeometries] = useState<RoadGeometry[]>([]);
  const [activeSession, setActiveSession] = useState<WalkingSession | null>(null);
  const [rawPoints, setRawPoints] = useState<GpsPoint[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [currentLocation, setCurrentLocation] = useState<CurrentLocationMarkerInput | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>("Konumun kontrol ediliyor...");
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [sessionTitleDraft, setSessionTitleDraft] = useState<string>("");

  const [sessionCrossedRoads, setSessionCrossedRoads] = useState<
    Array<{ roadSegmentId: string; roadName?: string }>
  >([]);

  const stopWatchRef = useRef<(() => void) | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapAdapterRef = useRef<LeafletMapAdapter | null>(null);
  const [expandedSessionIds, setExpandedSessionIds] = useState<Record<string, boolean>>({});
  const [highlightedSessionId, setHighlightedSessionId] = useState<string | null>(null);
  const sessionCardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const accumulatedMsRef = useRef<number>(0);
  const activeSegmentStartMsRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(AVATAR_STORAGE_KEY, selectedAvatar);
    } catch {
      // Depolama erişim hatası yoksayılır
    }
  }, [selectedAvatar]);

  useEffect(() => {
    if (!highlightedSessionId) return;
    const timer = window.setTimeout(() => {
      setHighlightedSessionId(null);
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [highlightedSessionId]);

  function handleDeleteSession(sessionId: string) {
    const target = localState.sessions.find((s) => s.id === sessionId);
    const label = target?.title?.trim() || sessionId;
    if (!window.confirm(`"${label}" rotas? ve kay?tl? noktalar? silinsin mi?`)) return;

    setLocalState((prev) => {
      const nextPointsBySessionId = { ...prev.pointsBySessionId };
      delete nextPointsBySessionId[sessionId];

      const nextSessions = prev.sessions.filter((s) => s.id !== sessionId);
      const nextSyncQueue = prev.syncQueue.filter((item) => item.entityId !== sessionId);

      const remainingCounts = new Map<string, number>();
      for (const s of nextSessions) {
        for (const roadId of new Set(s.matchedRoadIds ?? [])) {
          remainingCounts.set(roadId, (remainingCounts.get(roadId) ?? 0) + 1);
        }
      }

      const nextRoadVisits = prev.roadVisits
        .map((road) => ({ ...road, sessionCount: remainingCounts.get(road.roadSegmentId) ?? 0 }))
        .filter((road) => road.sessionCount > 0);

      return {
        ...prev,
        sessions: nextSessions,
        pointsBySessionId: nextPointsBySessionId,
        syncQueue: nextSyncQueue,
        roadVisits: nextRoadVisits,
      };
    });

    setExpandedSessionIds((prev) => {
      const next = { ...prev };
      delete next[sessionId];
      return next;
    });

    if (highlightedSessionId === sessionId) {
      setHighlightedSessionId(null);
    }
    setStatusMessage(`"${label}" rotas? silindi.`);
  }

  async function handleRenameSession(sessionId: string) {
  const target = localState.sessions.find((s) => s.id === sessionId);
  if (!target) return;

  const currentTitle = target.title?.trim() || sessionId;
  const nextTitle = window.prompt("Yeni oturum adını girin:", currentTitle);

  if (nextTitle === null) return;

  const trimmed = nextTitle.trim();

  if (!trimmed || trimmed.length > 100) {
    window.alert("Oturum adı boş olamaz ve 100 karakteri geçemez.");
    return;
  }

  const rawBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();

  if (!rawBase || !userSession?.token) {
    window.alert("Sunucu bağlantısı veya kullanıcı oturumu bulunamadı.");
    return;
  }

  const baseUrl = rawBase.replace(/\/+$/, "");

  try {
    const response = await fetch(
      `${baseUrl}/api/sessions/${encodeURIComponent(sessionId)}`,
      {
        method: "PATCH",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${userSession.token}`,
        },
        body: JSON.stringify({ title: trimmed }),
      }
    );

    const data = await response.json();

    if (!response.ok || !data.ok) {
      window.alert(data.error?.message || "Oturum adı kaydedilemedi.");
      return;
    }

    setLocalState((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) =>
        s.id === sessionId ? { ...s, title: trimmed } : s
      ),
    }));

    setStatusMessage("Oturum adı başarıyla kaydedildi.");
  } catch {
    window.alert("Sunucuya bağlanılamadı. Oturum adı kaydedilemedi.");
  }
}

  
  function focusSessionOnMap(sessionId: string) {
    const pts = localState.pointsBySessionId[sessionId] ?? [];
    if (pts.length > 0) {
      mapAdapterRef.current?.focusRoutePoints(pts);
      return;
    }
    const sess = localState.sessions.find((s) => s.id === sessionId);
    const roadId = sess?.matchedRoadIds?.[0];
    if (!roadId) return;
    const geom = roadGeometries.find((g) => g.roadSegmentId === roadId);
    if (!geom) return;
    const coords =
      geom.geometry.type === "LineString"
        ? geom.geometry.coordinates
        : geom.geometry.coordinates.flat();
    const fallbackPts: GpsPoint[] = coords
      .filter((c) => Array.isArray(c) && c.length >= 2)
      .map((c, i) => ({
        id: `${roadId}_${i}`,
        sessionId,
        latitude: Number(c[1]),
        longitude: Number(c[0]),
        timestamp: new Date().toISOString(),
        accuracyMeters: 10,
      }));
    if (fallbackPts.length > 0) {
      mapAdapterRef.current?.focusRoutePoints(fallbackPts);
    }
  }

  function focusRoadOnMap(roadSegmentId: string) {
    const matchingSession = localState.sessions.find((session) =>
      (session.matchedRoadIds ?? []).includes(roadSegmentId)
    );
    const sessionPoints = matchingSession
      ? localState.pointsBySessionId[matchingSession.id] ?? []
      : [];
    if (sessionPoints.length > 0 && matchingSession) {
      focusSessionOnMap(matchingSession.id);
      return;
    }

    const geometry = roadGeometries.find((road) => road.roadSegmentId === roadSegmentId);
    if (!geometry) return;
    const coordinates =
      geometry.geometry.type === "LineString"
        ? geometry.geometry.coordinates
        : geometry.geometry.coordinates.flat();
    const points: GpsPoint[] = coordinates
      .filter((coordinate) => Array.isArray(coordinate) && coordinate.length >= 2)
      .map((coordinate, index) => ({
        id: `${roadSegmentId}_${index}`,
        sessionId: matchingSession?.id ?? `road-${roadSegmentId}`,
        latitude: Number(coordinate[1]),
        longitude: Number(coordinate[0]),
        timestamp: new Date().toISOString(),
        accuracyMeters: 10,
      }));
    mapAdapterRef.current?.focusRoutePoints(points);
  }

  function handleSelectSessionFromMap(sessionId: string) {
    setActivePage("history");
    setSelectedHistorySessionId(sessionId);
    setExpandedSessionIds((prev) => ({ ...prev, [sessionId]: true }));
    setHighlightedSessionId(sessionId);
    focusSessionOnMap(sessionId);
  }

  useEffect(() => {
    if (activePage !== "history" || !selectedHistorySessionId) return;

    const frameId = window.requestAnimationFrame(() => {
      sessionCardRefs.current[selectedHistorySessionId]?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    });

  return () => window.cancelAnimationFrame(frameId);
}, [activePage, selectedHistorySessionId]);

  function computeTotalElapsedSeconds(nowMs: number = Date.now()): number {
    const runningMs =
      activeSession?.status === "active" && activeSegmentStartMsRef.current !== null
        ? Math.max(0, nowMs - activeSegmentStartMsRef.current)
        : 0;
    return Math.floor((accumulatedMsRef.current + runningMs) / 1000);
  }

  function resetTimingRefs() {
    accumulatedMsRef.current = 0;
    activeSegmentStartMsRef.current = null;
    setElapsedSeconds(0);
  }

  async function hydrateFromBackend(session: AuthUserSession, baseLocal: KerterizLocalState) {
    const rawBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
    if (!rawBase) return;
    const baseUrl = rawBase.replace(/\/+$/, "");

    try {
      const headers: Record<string, string> = { Accept: "application/json" };
      if (session.token) {
        headers.Authorization = `Bearer ${session.token}`;
      }

      const res = await fetch(
        `${baseUrl}/api/sessions?userId=${encodeURIComponent(session.userId)}`,
        { headers }
      );
      if (!res.ok) return;

      
      const data = (await res.json()) as BackendSessionsResponse;
      if (!data.ok) return;

      setRoadGeometries(data.roadGeometries ?? []);

      setLocalState((prev) => {
        const current = prev.sessions.length > 0 ? prev : baseLocal;
        const dbSessions = Array.isArray(data.sessions) ? data.sessions : [];
        const dbRoads = Array.isArray(data.roadVisits) ? data.roadVisits : [];

        const dbPointsBySessionId = data.pointsBySessionId ?? {};

        const mergedPointsBySessionId = {
          ...current.pointsBySessionId,
        };

        for (const [sessionId, dbPoints] of Object.entries(dbPointsBySessionId)) {
          const localPoints = mergedPointsBySessionId[sessionId] ?? [];

          const pointsById = new Map<string, GpsPoint>();

          for (const point of dbPoints) {
            pointsById.set(point.id, point);
          }

          for (const point of localPoints) {
            pointsById.set(point.id, point);
          }

          mergedPointsBySessionId[sessionId] = Array.from(pointsById.values()).sort(
            (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)
          );
        }

        const sessionById = new Map<string, WalkingSession>();
        for (const s of dbSessions) {
          sessionById.set(s.id, { ...s, synced: true });
        }
        for (const localS of current.sessions) {
          const existing = sessionById.get(localS.id);
          if (!existing) {
            sessionById.set(localS.id, localS);
          } else if (!localS.synced && current.syncQueue.some((q) => q.entityId === localS.id)) {
            sessionById.set(localS.id, localS);
          }
        }

        const mergedSessions = Array.from(sessionById.values()).sort((a, b) =>
          b.startedAt.localeCompare(a.startedAt)
        );

        return {
          ...current,
          sessions: mergedSessions,
          roadVisits: dbRoads,
          pointsBySessionId: mergedPointsBySessionId,
        };
      });
    } catch {
      // Ağ hatasında yerel kayıtlar korunur
    }
  }

  useEffect(() => {
    clearLegacySharedLocalState();

    const stored = getStoredAuthSession();
    if (!stored) {
      setUserSession(null);
      setAuthChecking(false);
      return;
    }

    const userState = loadLocalState(stored.userId);
    setLocalState(userState);
    setUserSession(stored);
    setAuthChecking(false);
    void hydrateFromBackend(stored, userState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleAuthenticated(session: AuthUserSession) {
    resetTimingRefs();
    setActiveSession(null);
    setRawPoints([]);
    setSessionCrossedRoads([]);
    setSessionTitleDraft("");
    const userState = loadLocalState(session.userId);
    setLocalState(userState);
    setUserSession(session);
    void hydrateFromBackend(session, userState);
  }

  useEffect(() => {
    if (!userSession) return;
    saveLocalState(localState, userSession.userId);
  }, [localState, userSession]);

useEffect(() => {
  if (authChecking || !userSession) return;

  let rafId = 0;
  let timeoutId = 0;
  let resizeObserver: ResizeObserver | null = null;

  rafId = requestAnimationFrame(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    if (!mapAdapterRef.current) {
      mapAdapterRef.current = new LeafletMapAdapter(container);
    }

    setMapReady(true);

    mapAdapterRef.current.refreshSize();

    timeoutId = window.setTimeout(() => {
      mapAdapterRef.current?.refreshSize();
    }, 250);

    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        mapAdapterRef.current?.refreshSize();
      });

      resizeObserver.observe(container);
    }
  });

  return () => {
    cancelAnimationFrame(rafId);
    window.clearTimeout(timeoutId);
    resizeObserver?.disconnect();

    mapAdapterRef.current?.destroy();
    mapAdapterRef.current = null;

    setMapReady(false);
  };
}, [authChecking, userSession]);

  function locateMe(shouldCenter = true) {
    if (!isGeolocationSupported()) {
      setStatusMessage("Tarayıcı konum özelliğini desteklemiyor.");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const loc: CurrentLocationMarkerInput = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy,
        };
        setCurrentLocation(loc);
        mapAdapterRef.current?.refreshSize();
        mapAdapterRef.current?.renderCurrentLocation(loc, shouldCenter);
        setStatusMessage(
          `Konumun bulundu (±${Math.round(pos.coords.accuracy)} m). Yeni bir yürüyüş oturumu başlatmaya hazır.`
        );
      },
      (err) => {
        setStatusMessage(`Konum alınamadı: ${err.message}`);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );
  }

  useEffect(() => {
    if (!userSession) return;
    locateMe(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userSession]);

  useEffect(() => {
    function handleVisibilityChange() {
      if (!activeSession) return;
      setElapsedSeconds(computeTotalElapsedSeconds(Date.now()));

      if (document.visibilityState === "hidden" && activeSession.status === "active") {
        setStatusMessage(
          "Ekran/sekme arka planda: Süre zaman damgasıyla devam eder, mobil tarayıcıda GPS noktaları kısıtlanabilir."
        );
      } else if (document.visibilityState === "visible" && activeSession.status === "active") {
        mapAdapterRef.current?.refreshSize();
        setStatusMessage("Ekran tekrar aktif — süre güncellendi ve konum kaydı sürüyor.");
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSession]);

  useEffect(() => {
    if (!activeSession || activeSession.status !== "active") {
      setElapsedSeconds(computeTotalElapsedSeconds(Date.now()));
      return;
    }

    setElapsedSeconds(computeTotalElapsedSeconds(Date.now()));
    const timer = window.setInterval(() => {
      setElapsedSeconds(computeTotalElapsedSeconds(Date.now()));
    }, 1000);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSession]);

  useEffect(() => {
    if (!activeSession || activeSession.status !== "active") {
      stopWatchRef.current?.();
      stopWatchRef.current = null;
      return;
    }

    const stopWatch = watchWalkingLocation(activeSession.id, {
      onPoint: (point) => {
        setRawPoints((prev) => [...prev, point]);
        const loc: CurrentLocationMarkerInput = {
          latitude: point.latitude,
          longitude: point.longitude,
          accuracyMeters: point.accuracyMeters,
        };
        setCurrentLocation(loc);
        mapAdapterRef.current?.renderCurrentLocation(loc, false);
      },
      onError: (msg) => {
        setStatusMessage(`GPS Uyarısı: ${msg}`);
      },
    });

    stopWatchRef.current = stopWatch;

    return () => {
      stopWatch();
      stopWatchRef.current = null;
    };
  }, [activeSession]);

  useEffect(() => {
    if (!activeSession || activeSession.status !== "active") return;

    const pressedKeys = new Set<string>();
    const stepScale = 0.00018;

    function isTypingTarget(target: EventTarget | null): boolean {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (isTypingTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (!["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(key)) {
        return;
      }
      e.preventDefault();
      pressedKeys.add(key);
    }

    function handleKeyUp(e: KeyboardEvent) {
      pressedKeys.delete(e.key.toLowerCase());
    }

    function handleBlur() {
      pressedKeys.clear();
    }

    const intervalId = window.setInterval(() => {
      let dLat = 0;
      let dLon = 0;
      if (pressedKeys.has("arrowup") || pressedKeys.has("w")) dLat += stepScale;
      if (pressedKeys.has("arrowdown") || pressedKeys.has("s")) dLat -= stepScale;
      if (pressedKeys.has("arrowright") || pressedKeys.has("d")) dLon += stepScale;
      if (pressedKeys.has("arrowleft") || pressedKeys.has("a")) dLon -= stepScale;
      if (dLat === 0 && dLon === 0) return;

      setRawPoints((prev) => {
        const lastPoint = prev[prev.length - 1];
        const baseLat = lastPoint ? lastPoint.latitude : currentLocation?.latitude ?? 40.7654;
        const baseLon = lastPoint ? lastPoint.longitude : currentLocation?.longitude ?? 29.9408;
        const nextTs = lastPoint ? Date.parse(lastPoint.timestamp) + 12_000 : Date.now();

        const nextPoint: GpsPoint = {
          id: `${activeSession.id}_kbd_${prev.length + 1}`,
          sessionId: activeSession.id,
          latitude: baseLat + dLat,
          longitude: baseLon + dLon,
          timestamp: new Date(nextTs).toISOString(),
          accuracyMeters: 8,
        };

        setCurrentLocation({
          latitude: nextPoint.latitude,
          longitude: nextPoint.longitude,
          accuracyMeters: nextPoint.accuracyMeters,
        });

        return [...prev, nextPoint];
      });
    }, 550);

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, [activeSession, currentLocation]);

  const cleanPoints = useMemo(() => filterGpsPoints(rawPoints), [rawPoints]);
  const liveDistanceMeters = useMemo(
    () => calculateTotalWalkingDistanceMeters(cleanPoints),
    [cleanPoints]
  );

  const nearbyHistoricalRoutes = useMemo(() => {
  if (!currentLocation) return [];

  return localState.sessions
    .filter((session) => session.status === "completed")
    .map((session) => {
      const points = localState.pointsBySessionId[session.id] ?? [];

      if (points.length === 0) return null;

      let nearestDistance = Infinity;

      for (const point of points) {
        const distance = calculateDistanceBetweenCoordinates(
          currentLocation.latitude,
          currentLocation.longitude,
          point.latitude,
          point.longitude
        );

        nearestDistance = Math.min(nearestDistance, distance);
      }

      return {
        session,
        distanceFromUser: nearestDistance,
      };
    })
    .filter(
      (item): item is NonNullable<typeof item> => item !== null
    )
    .sort((a, b) => a.distanceFromUser - b.distanceFromUser)
    .slice(0, 3);
}, [currentLocation, localState.sessions, localState.pointsBySessionId]);

  const coloredRoads: ColoredRoadSegment[] = useMemo(() => {
    const geometryNamesById = new Map(
      roadGeometries.map((road) => [road.roadSegmentId, road.roadName])
    );

    return localState.roadVisits.map((visit: RoadSegmentVisit) => ({
      ...visit,
      roadName: getValidRoadName(
        getValidRoadName(visit.roadName) ??
        getValidRoadName(geometryNamesById.get(visit.roadSegmentId))
      ),
      visual: getRoadVisualState(visit.sessionCount),
    }));
  }, [localState.roadVisits, roadGeometries]);

  const { namedRoads, unnamedRoads } = useMemo(() => {
    const namedMap = new Map<string, {
      roadSegmentId: string;
      roadSegmentIds: string[];
      roadName: string;
      sessionCount: number;
      visual: ColoredRoadSegment["visual"];
    }>();
    const unnamed: ColoredRoadSegment[] = [];

    for (const road of coloredRoads) {
      const name = getValidRoadName(road.roadName);
      if (!name || isUnnamedRoad(name)) {
        unnamed.push(road);
        continue;
      }
      const key = name.toLocaleLowerCase("tr-TR");
      const existing = namedMap.get(key);
      if (!existing) {
        namedMap.set(key, {
          roadSegmentId: road.roadSegmentId,
          roadSegmentIds: [road.roadSegmentId],
          roadName: name,
          sessionCount: road.sessionCount,
          visual: road.visual,
        });
      } else {
        existing.roadSegmentIds.push(road.roadSegmentId);
        if (road.sessionCount > existing.sessionCount) {
          existing.sessionCount = road.sessionCount;
          existing.roadSegmentId = road.roadSegmentId;
          existing.visual = road.visual;
        }
      }
    }

    const named = Array.from(namedMap.values()).map((road) => {
      const matchedSessions = localState.sessions.filter((session) =>
        (session.matchedRoadIds ?? []).some((id) => road.roadSegmentIds.includes(id))
      );
      const sessionCount = Math.max(matchedSessions.length, road.sessionCount);
      return { ...road, sessionCount, visual: getRoadVisualState(sessionCount) };
    }).sort((a, b) => b.sessionCount - a.sessionCount);
    return { namedRoads: named, unnamedRoads: unnamed };
  }, [coloredRoads, localState.sessions]);

  const selectedRoadDetail = useMemo(() => {
    if (!selectedRoadId) return null;
    const road = localState.roadVisits.find((r) => r.roadSegmentId === selectedRoadId);
    if (!road) return null;

    const visual = getRoadVisualState(road.sessionCount);
    const passingSessions = localState.sessions.filter(
      (s) => Array.isArray(s.matchedRoadIds) && s.matchedRoadIds.includes(road.roadSegmentId)
    );

    return {
      road,
      visual,
      passingSessions,
    };
  }, [selectedRoadId, localState.roadVisits, localState.sessions]);

  const mapRoadGeometries: RoadGeometryInput[] = useMemo(() => {
    const roadCountById = new Map<string, number>();

    for (const road of localState.roadVisits) {
      roadCountById.set(road.roadSegmentId, road.sessionCount);
    }

    return roadGeometries.map((road) => {
      const sessionCount = roadCountById.get(road.roadSegmentId) ?? 1;
      const visualState = getRoadVisualState(sessionCount);

      const visitName = localState.roadVisits.find(
        (visit) => visit.roadSegmentId === road.roadSegmentId
      )?.roadName;

      return {
        ...road,
        roadName: getRoadDisplayName(
          getValidRoadName(road.roadName) ?? getValidRoadName(visitName)
        ),
        sessionCount,
        color: visualState.color,
      };
    });
  }, [roadGeometries, localState.roadVisits]);
  
const mapRoutes: RoutePolylineInput[] = useMemo(() => {
  const selectedSessionId =
    activePage === "home"
      ? selectedHomeRouteId
      : activePage === "history"
        ? selectedHistorySessionId
        : null;

  const selectedRoute: RoutePolylineInput[] = [];

  if (selectedSessionId) {
    const session = localState.sessions.find(
      (item) => item.id === selectedSessionId
    );

    const points = localState.pointsBySessionId[selectedSessionId] ?? [];

    if (session && points.length >= 2) {
      selectedRoute.push({
        id: session.id,
        points,
        color: "#7C8558",
        roadSegmentIds: session.matchedRoadIds ?? [],
        label: session.title || session.id,
      });
    }
  }

  if (
    activePage === "home" &&
    activeSession?.status === "active" &&
    cleanPoints.length >= 3
  ) {
    selectedRoute.push({
      id: "active-live-route",
      points: cleanPoints,
      color: "#7C8558",
      label: "Canlı Rota",
    });
  }

  return selectedRoute;
}, [
  activePage,
  selectedHomeRouteId,
  selectedHistorySessionId,
  localState.sessions,
  localState.pointsBySessionId,
  activeSession,
  cleanPoints,
]);

  useEffect(() => {
    mapAdapterRef.current?.setOnRouteSelect((clickedRoute) => {
      const targetSessionId = clickedRoute.sessionId ?? clickedRoute.id;
      if (targetSessionId && targetSessionId !== "active-live-route") {
        handleSelectSessionFromMap(targetSessionId);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userSession]);

  useEffect(() => {
  if (!mapReady || !mapAdapterRef.current) return;

  const lastClean =
    activePage === "home" && activeSession?.status === "active"
      ? cleanPoints[cleanPoints.length - 1]
      : undefined;

  mapAdapterRef.current.renderRoutes(mapRoutes, lastClean);

  mapAdapterRef.current.renderRoadGeometries(
    activePage === "roads" ? mapRoadGeometries : [],
    activePage === "roads" ? selectedRoadId : null
  );

  if (currentLocation) {
    mapAdapterRef.current.renderCurrentLocation(currentLocation, false);
  } else {
    mapAdapterRef.current.renderCurrentLocation(null, false);
  }
}, [
  mapReady,
  activePage,
  activeSession,
  mapRoutes,
  mapRoadGeometries,
  selectedRoadId,
  cleanPoints,
  currentLocation,
]);

useEffect(() => {
  const frameId = window.requestAnimationFrame(() => {
    mapAdapterRef.current?.refreshSize();
  });

  return () => window.cancelAnimationFrame(frameId);
}, [activePage]);

  function handleStart() {
    if (!userSession) return;

    const nowMs = Date.now();
    accumulatedMsRef.current = 0;
    activeSegmentStartMsRef.current = nowMs;

    const trimmedTitle = sessionTitleDraft.trim();
    const newSession: WalkingSession = {
      ...startWalkingSession({
        id: `session_${nowMs}`,
        userId: userSession.userId,
        startedAt: new Date(nowMs).toISOString(),
      }),
      ...(trimmedTitle ? { title: trimmedTitle } : {}),
    };
    setActiveSession(newSession);
    setRawPoints([]);
    setSessionCrossedRoads([]);
    setSessionTitleDraft("");
    setElapsedSeconds(0);
    setStatusMessage("Oturum başladı — Yön tuşları (WASD / Ok) veya GPS ile rota kaydediliyor.");
  }

  function handlePauseOrResume() {
    if (!activeSession) return;
    const nowMs = Date.now();

    if (activeSession.status === "active") {
      if (activeSegmentStartMsRef.current !== null) {
        accumulatedMsRef.current += Math.max(0, nowMs - activeSegmentStartMsRef.current);
        activeSegmentStartMsRef.current = null;
      }
      setElapsedSeconds(Math.floor(accumulatedMsRef.current / 1000));
      setActiveSession(pauseWalkingSession(activeSession));
      setStatusMessage("Oturum duraklatıldı.");
    } else if (activeSession.status === "paused") {
      activeSegmentStartMsRef.current = nowMs;
      setElapsedSeconds(computeTotalElapsedSeconds(nowMs));
      setActiveSession(resumeWalkingSession(activeSession));
      setStatusMessage("Oturum devam ediyor.");
    }
  }
  void handlePauseOrResume;

  async function handleFinish() {
    if (!activeSession || !userSession) return;

    stopWatchRef.current?.();
    stopWatchRef.current = null;

    const endMs = Date.now();
    if (activeSession.status === "active" && activeSegmentStartMsRef.current !== null) {
      accumulatedMsRef.current += Math.max(0, endMs - activeSegmentStartMsRef.current);
      activeSegmentStartMsRef.current = null;
    }
    const finalDurationSeconds = Math.max(0, Math.floor(accumulatedMsRef.current / 1000));
    setElapsedSeconds(finalDurationSeconds);

    const { session: completedSession, cleanPoints: finalCleanPoints } = finishWalkingSession({
      session: activeSession,
      rawPoints,
      endedAt: new Date(endMs).toISOString(),
      activeDurationSeconds: finalDurationSeconds,
    });

    const allCrossedRoads = [...sessionCrossedRoads];

    const uniqueMatchedRoadIds = Array.from(
      new Set(allCrossedRoads.map((r) => r.roadSegmentId).filter(Boolean))
    );
    const sessionWithRoads: WalkingSession = {
      ...completedSession,
      matchedRoadIds: uniqueMatchedRoadIds,
    };

    const updatedRoadVisits = mergeSessionRoadVisits({
      existingVisits: localState.roadVisits,
      crossedRoadSegmentsInSession: allCrossedRoads,
    }).map(({ visual: _visual, ...visit }) => visit);

    setLocalState((prev) => {
      const nextState: KerterizLocalState = {
        sessions: [sessionWithRoads, ...prev.sessions],
        pointsBySessionId: {
          ...prev.pointsBySessionId,
          [completedSession.id]: finalCleanPoints,
        },
        roadVisits: updatedRoadVisits,
        syncQueue: prev.syncQueue,
      };

      return enqueueSyncItem(nextState, {
        id: `sync_${completedSession.id}_${Date.now()}`,
        entityType: "session",
        entityId: completedSession.id,
        createdAt: new Date().toISOString(),
      });
    });

    resetTimingRefs();
    setActiveSession(null);
    setSessionCrossedRoads([]);
    setStatusMessage(
      `Oturum tamamlandı (${completedSession.distanceMeters.toFixed(0)} m, ${formatDuration(completedSession.durationSeconds)}). Senkronizasyon kuyruğuna eklendi.`
    );
  }

  async function handleSyncQueue() {
    if (isSyncing || localState.syncQueue.length === 0) return;

    setIsSyncing(true);
    setStatusMessage("Senkronizasyon kuyruğu sunucuya gönderiliyor...");

    const activeUserId = userSession?.userId ?? "local-user-1";
    const pushHandler = createBackendPushHandler(activeUserId, userSession?.token);
    const result = await processSyncQueue(localState, pushHandler);

    setLocalState(result.nextState);
    if (userSession) {
      await hydrateFromBackend(userSession, result.nextState);
    }
    setIsSyncing(false);
    setStatusMessage(
      `Senkronizasyon tamamlandı: ${result.syncedCount} kayıt işlendi, ${result.failedCount} hata.`
    );
  }

  async function handleLogout() {
    stopWatchRef.current?.();
    stopWatchRef.current = null;
    resetTimingRefs();
    setActiveSession(null);
    setSessionCrossedRoads([]);
    await logoutUser();
    setUserSession(null);
  }

  if (authChecking) {
    return (
      <main
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: "system-ui, -apple-system, sans-serif",
          backgroundColor: "#f5efe6",
          color: "#24211e",
        }}
      >
        Oturum kontrol ediliyor...
      </main>
    );
  }

  if (!userSession) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const scrollButtons = (
    <div
     className="kerteriz-scroll-buttons"
      aria-label="Sayfa içi kaydırma"
      style={{
        position: "fixed",
        left: "auto",
        top: "auto",
        right: 20,
        bottom: 20,
        zIndex: 2147483647,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        aria-label="Yukarı çık"
        title="Yukarı çık"
        style={{
          minWidth: 78,
          height: 40,
          padding: "0 12px",
          borderRadius: 999,
          backgroundColor: "#7C8558",
          color: "#FFFFFF",
          border: "2px solid #FFFFFF",
          boxShadow: "0 8px 20px rgba(0, 0, 0, 0.22)",
          fontSize: 13,
          fontWeight: 700,
          cursor: "pointer",
        }}
      >
        Yukarı ↑
      </button>
      <button
        type="button"
        onClick={() =>
          window.scrollTo({
            top: Math.max(document.body.scrollHeight, document.documentElement.scrollHeight),
            behavior: "smooth",
          })
        }
        aria-label="Aşağı in"
        title="Aşağı in"
        style={{
          minWidth: 78,
          height: 40,
          padding: "0 12px",
          borderRadius: 999,
          backgroundColor: "#24211E",
          color: "#FFFFFF",
          border: "2px solid #FFFFFF",
          boxShadow: "0 8px 20px rgba(0, 0, 0, 0.22)",
          fontSize: 13,
          fontWeight: 700,
          cursor: "pointer",
        }}
      >
        Aşağı ↓
      </button>
    </div>
  );

  
  return (
    <main id="durum" className="kerteriz-shell">
      <header className="kerteriz-topbar kerteriz-topbar-compact">
        <div className="kerteriz-brand" data-avatar={selectedAvatar}>
          <img
            src={AVATAR_MAP[selectedAvatar]}
            alt="Seçili gezgin avatarı"
            className="kerteriz-brand-avatar"
          />
          <div className="kerteriz-brand-copy">
            <h1>Kerteriz</h1>
            <p>Yürüyüş ve Keşif Haritası</p>
          </div>
        </div>

        <nav className="kerteriz-nav-inline" aria-label="Ana menü">
          <button
            type="button"
            className={activePage === "home" ? "active" : ""}
            onClick={() => {
              setActivePage("home");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            Ana Sayfa
          </button>

          <button
            type="button"
            className={activePage === "roads" ? "active" : ""}
            onClick={() => {
              setActivePage("roads");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            Keşfedilen Yollar
          </button>

          <button
            type="button"
            className={activePage === "history" ? "active" : ""}
            onClick={() => {
              setActivePage("history");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            Geçmiş
          </button>

          <button
            type="button"
            className={activePage === "profile" ? "active" : ""}
            onClick={() => {
              setActivePage("profile");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            Profil
          </button>
        </nav>

        <div className="kerteriz-user-box">
          <span className="kerteriz-user-pill">@{userSession.username}</span>
          <button type="button" onClick={handleLogout} className="kerteriz-btn">
            Çıkış Yap
          </button>
        </div>
      </header>

      <div className={`kerteriz-page-layout kerteriz-page-${activePage}`}>
        {activePage === "home" && (
          <section className="kerteriz-home-intro">
            <section className="kerteriz-hero-card">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 12,
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    color: "var(--text-muted)",
                  }}
                >
                  Karakter Seçimi:
                </span>

                <div style={{ display: "flex", gap: 6 }}>
                  {(["woman_1", "woman_2", "man_1", "man_2"] as const).map((av) => (
                    <button
                      key={av}
                      type="button"
                      onClick={() => setSelectedAvatar(av)}
                      data-avatar={av}
                      className={`avatar-select-btn ${
                        selectedAvatar === av ? "active" : ""
                      }`}
                      style={{
                        border:
                          selectedAvatar === av
                            ? "2px solid var(--brand-terracotta)"
                            : "1px solid var(--border-warm)",
                        background:
                          selectedAvatar === av
                            ? "var(--bg-pink-tint)"
                            : "#fff",
                        cursor: "pointer",
                      }}
                    >
                      <img src={AVATAR_MAP[av]} alt={av} />
                    </button>
                  ))}
                </div>
              </div>

              <div
                className="kerteriz-hero-frame"
                style={{
                  backgroundImage: "url('/illustrations/background_trail.png')",
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                  height: 250,
                  borderRadius: 14,
                  border: "1px solid var(--border-warm)",
                  position: "relative",
                  overflow: "hidden",
                  display: "flex",
                  justifyContent: "center",
                  alignItems: "flex-end",
                  paddingBottom: 6,
                }}
              >
                <img
                  src={AVATAR_MAP[selectedAvatar]}
                  alt="Keşif Karakteri"
                  className="kerteriz-hero-img"
                  style={{
                    maxHeight: 210,
                    zIndex: 2,
                    filter: "drop-shadow(0px 4px 8px rgba(36, 33, 30, 0.18))",
                    pointerEvents: "none",
                  }}
                />
              </div>

              <h2 style={{ margin: "10px 0 0", fontSize: 18, fontWeight: 700 }}>
                Keşfetmeye Hazır mısın?
              </h2>
              <p
                style={{
                  margin: "4px 0 0",
                  fontSize: 13,
                  color: "var(--text-muted)",
                }}
              >
                {statusMessage}
              </p>
            </section>

            <section className="kerteriz-kpi-grid" aria-label="Oturum metrikleri">
              <div className="kerteriz-kpi-card">
                <div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    Durum
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                    {activeSession ? activeSession.status.toUpperCase() : "IDLE"}
                  </div>
                </div>
                <img
                  src="/illustrations/icon-coffe.png"
                  alt="Durum"
                  className="kerteriz-kpi-icon"
                />
              </div>

              <div className="kerteriz-kpi-card">
                <div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    Süre
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                    {formatDuration(elapsedSeconds)}
                  </div>
                </div>
                <img
                  src="/illustrations/icon-compass.png"
                  alt="Süre"
                  className="kerteriz-kpi-icon"
                />
              </div>

              <div className="kerteriz-kpi-card">
                <div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    Temiz Mesafe
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                    {liveDistanceMeters.toFixed(0)} m
                  </div>
                </div>
                <img
                  src="/illustrations/icon-boots.png"
                  alt="Mesafe"
                  className="kerteriz-kpi-icon"
                />
              </div>

              <div className="kerteriz-kpi-card">
                <div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    Geçerli GPS Noktası
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                    {cleanPoints.length} / {rawPoints.length}
                  </div>
                </div>
                <img
                  src="/illustrations/icon-signpost.png"
                  alt="GPS"
                  className="kerteriz-kpi-icon"
                />
              </div>
            </section>
          </section>
        )}

        <section className="kerteriz-map-area" id="harita">
          {activePage === "home" && (
            <div className="kerteriz-action-bar">
              <div className="kerteriz-action-group">
                {!activeSession ? (
                  <>
                    <input
                      type="text"
                      value={sessionTitleDraft}
                      onChange={(e) => setSessionTitleDraft(e.target.value)}
                      placeholder="Oturum adı (opsiyonel)"
                      className="kerteriz-btn"
                      style={{ minWidth: 185, cursor: "text" }}
                    />
                    <button
                      type="button"
                      onClick={handleStart}
                      className="kerteriz-btn kerteriz-btn-primary"
                    >
                      Start (Yürüyüş Başlat)
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleFinish}
                    className="kerteriz-btn kerteriz-btn-danger"
                  >
                    Finish (Bitir)
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => locateMe(true)}
                  className="kerteriz-btn"
                >
                  Konumuma Git
                </button>
              </div>
            </div>
          )}

          <section className="kerteriz-map-card">
            <div
              key={userSession.userId}
              ref={mapContainerRef}
              style={{
                width: "100%",
                height: 430,
                minHeight: 430,
                borderRadius: 12,
                overflow: "hidden",
                position: "relative",
              }}
            />
          </section>
        </section>

        {activePage === "home" && (
          <section className="kerteriz-nearby-panel kerteriz-panel">
            <div style={{ marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>
                Yakınındaki Keşifler
              </h2>
              <p
                style={{
                  margin: "4px 0 0",
                  fontSize: 13,
                  color: "var(--text-muted)",
                }}
              >
                Konumuna en yakın üç eski yürüyüş rotası.
              </p>
            </div>

            {!currentLocation ? (
              <p style={{ margin: 0, color: "var(--text-muted)", fontSize: 13 }}>
                Yakınındaki rotaları görmek için konumunu aç.
              </p>
            ) : nearbyHistoricalRoutes.length === 0 ? (
              <p style={{ margin: 0, color: "var(--text-muted)", fontSize: 13 }}>
                Henüz gösterilebilecek tamamlanmış bir yürüyüş rotası yok.
              </p>
            ) : (
              <div className="kerteriz-nearby-grid">
                {nearbyHistoricalRoutes.map(({ session, distanceFromUser }) => {
                  const isSelected = selectedHomeRouteId === session.id;

                  return (
                    <button
                      key={session.id}
                      type="button"
                      className={`kerteriz-nearby-card ${
                        isSelected ? "active" : ""
                      }`}
                      onClick={() =>
                        setSelectedHomeRouteId((previous) =>
                          previous === session.id ? null : session.id
                        )
                      }
                    >
                      <strong>
                        {session.title?.trim() || "İsimsiz yürüyüş"}
                      </strong>
                      <span>
                        {formatSessionDate(session.startedAt)}
                      </span>
                      <span>
                        {formatSessionDistance(session.distanceMeters)} ·{" "}
                        {formatShortDuration(session.durationSeconds)}
                      </span>
                      <span>
                        Sana yaklaşık{" "}
                        {formatSessionDistance(distanceFromUser)} uzaklıkta
                      </span>
                      <span className="kerteriz-nearby-action">
                        {isSelected ? "Rotayı gizle" : "Rotayı haritada göster"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {activePage === "roads" && (
          <section className="kerteriz-road-page-content">
            <section className="kerteriz-panel kerteriz-roads-section" id="yollar">
              <div className="kerteriz-roads-heading">
                <div>
                  <h2 style={{ margin: 0, fontSize: 18 }}>Keşfedilen Yollar</h2>
                  <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-muted)" }}>
                    Renkler, yolların kaç oturumda geçildiğini gösterir.
                  </p>
                </div>
                <div className="kerteriz-road-tabs" role="tablist" aria-label="Yol türü">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={roadSubTab === "named"}
                    className={`kerteriz-road-tab ${roadSubTab === "named" ? "active" : ""}`}
                    onClick={() => setRoadSubTab("named")}
                  >
                    İsimli Yollar ({namedRoads.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={roadSubTab === "unnamed"}
                    className={`kerteriz-road-tab ${roadSubTab === "unnamed" ? "active" : ""}`}
                    onClick={() => setRoadSubTab("unnamed")}
                  >
                    İsimsiz Yollar ({unnamedRoads.length})
                  </button>
                </div>
              </div>

              {roadSubTab === "named" ? (
                namedRoads.length === 0 ? (
                  <p style={{ margin: 0, color: "var(--text-muted)" }}>Henüz isimli yol kaydı yok.</p>
                ) : (
                  <div className="kerteriz-road-grid kerteriz-roads-list-scroll">
                    {namedRoads.map((road) => (
                      <button
                        key={road.roadSegmentId}
                        type="button"
                        onClick={() => {
                          setSelectedRoadId(road.roadSegmentId);
                          focusRoadOnMap(road.roadSegmentId);
                        }}
                        className={`kerteriz-road-chip ${selectedRoadId === road.roadSegmentId ? "active" : ""}`}
                      >
                        <div className="kerteriz-road-chip-main">
                          <img
                            src="/illustrations/icon-signpost.png"
                            alt=""
                            className="kerteriz-badge-img"
                          />
                          <div className="kerteriz-road-chip-copy">
                            <strong>{road.roadName}</strong>
                            <span>{road.sessionCount} oturum</span>
                          </div>
                        </div>
                        <span
                          className="kerteriz-freq-badge"
                          style={{ backgroundColor: road.visual.color }}
                          title={`${road.visual.colorName} · ${road.sessionCount} oturum`}
                        >
                          {road.visual.colorName} · {road.sessionCount}
                        </span>
                      </button>
                    ))}
                  </div>
                )
              ) : (
                <section className="kerteriz-unnamed-summary" aria-label="İsimsiz yol özeti">
                  <div className="kerteriz-unnamed-summary-row">
                    <div>
                      <strong>{unnamedRoads.length} isimsiz yol kaydı</strong>
                      <p>
                        {unnamedRoads.reduce((total, road) => total + road.sessionCount, 0)} toplam yol geçişi
                      </p>
                    </div>
                    <div className="kerteriz-unnamed-actions">
                      <button
                        type="button"
                        className="kerteriz-btn"
                        aria-expanded={showUnnamedRoads}
                        aria-controls="kerteriz-unnamed-list"
                        onClick={() => setShowUnnamedRoads((visible) => !visible)}
                      >
                        {showUnnamedRoads ? "Listeyi Gizle" : "Listeyi Göster"}
                      </button>
                      <button
                        type="button"
                        className="kerteriz-btn"
                        disabled={unnamedRoads.length === 0}
                        onClick={() => {
                          const json = JSON.stringify(
                            unnamedRoads.map(({ roadSegmentId, roadName, sessionCount }) => ({
                              roadSegmentId,
                              roadName: roadName ?? null,
                              sessionCount,
                            })),
                            null,
                            2
                          );
                          const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
                          const link = document.createElement("a");
                          link.href = url;
                          link.download = "isimsiz-yollar.json";
                          link.click();
                          window.setTimeout(() => URL.revokeObjectURL(url), 0);
                        }}
                      >
                        JSON İndir
                      </button>
                    </div>
                  </div>
                  {showUnnamedRoads && (
                    <div
                      id="kerteriz-unnamed-list"
                      className="kerteriz-road-grid kerteriz-roads-list-scroll"
                    >
                      {unnamedRoads.map((road) => (
                        <button
                          key={road.roadSegmentId}
                          type="button"
                          onClick={() => {
                            setSelectedRoadId(road.roadSegmentId);
                            focusRoadOnMap(road.roadSegmentId);
                          }}
                          className={`kerteriz-road-chip ${selectedRoadId === road.roadSegmentId ? "active" : ""}`}
                        >
                          <div className="kerteriz-road-chip-main">
                            <span className="kerteriz-road-dot" style={{ backgroundColor: road.visual.color }} />
                            <div className="kerteriz-road-chip-copy">
                              <strong>{getRoadDisplayName(road.roadName)}</strong>
                              <span>{road.sessionCount} oturum</span>
                            </div>
                          </div>
                          <span className="kerteriz-freq-badge" style={{ backgroundColor: road.visual.color }}>
                            {road.visual.colorName} · {road.sessionCount}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </section>

            {selectedRoadDetail && (
              <section
                className="kerteriz-panel"
                style={{
                  borderLeft: `6px solid ${selectedRoadDetail.visual.color}`,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                    marginBottom: 10,
                  }}
                >
                  <div>
                    <h2 style={{ margin: 0, fontSize: 18 }}>
                      Yol Geçiş Geçmişi:{" "}
                      {getRoadDisplayName(selectedRoadDetail.road.roadName)}
                    </h2>
                    <p
                      style={{
                        margin: "4px 0 0",
                        fontSize: 13,
                        color: "var(--text-muted)",
                      }}
                    >
                      Durum:{" "}
                      <strong style={{ color: selectedRoadDetail.visual.color }}>
                        {selectedRoadDetail.visual.colorName} (
                        {selectedRoadDetail.visual.color})
                      </strong>{" "}
                      — Toplam {selectedRoadDetail.road.sessionCount} oturum
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedRoadId(null)}
                    className="kerteriz-btn"
                  >
                    Kapat
                  </button>
                </div>

                {selectedRoadDetail.passingSessions.length === 0 ? (
                  <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
                    Bu yola ait oturum zaman kaydı bulunamadı.
                  </p>
                ) : (
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: 18,
                      display: "grid",
                      gap: 6,
                      fontSize: 14,
                    }}
                  >
                    {selectedRoadDetail.passingSessions.map((sess) => (
                      <li key={sess.id}>
                        <strong>
                          {formatSessionDate(sess.startedAt)} ·{" "}
                          {formatSessionTime(sess.startedAt)}
                          {sess.endedAt
                            ? `–${formatSessionTime(sess.endedAt)}`
                            : ""}
                        </strong>
                        {" · "}
                        {formatSessionDistance(sess.distanceMeters)}
                        {" · "}
                        {formatShortDuration(sess.durationSeconds)}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </section>
        )}

        {activePage === "history" && (
          <section className="kerteriz-history-page-content">
            <section className="kerteriz-panel kerteriz-history-panel">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                  marginBottom: 8,
                }}
              >
                <h2 style={{ margin: 0, fontSize: 18 }}>
                  Oturum Geçmişi
                </h2>
                <button
                  type="button"
                  onClick={handleSyncQueue}
                  disabled={isSyncing || localState.syncQueue.length === 0}
                  className="kerteriz-btn kerteriz-btn-primary"
                  style={{
                    opacity:
                      isSyncing || localState.syncQueue.length === 0 ? 0.55 : 1,
                  }}
                >
                  {isSyncing ? "Senkronize Ediliyor..." : "Kuyruğu Senkronize Et"}
                </button>
              </div>

              <p
                style={{
                  margin: "0 0 12px",
                  fontSize: 13,
                  color: "var(--text-muted)",
                }}
              >
                Toplam Oturum: {localState.sessions.length} | Bekleyen Sync
                Kuyruğu: {localState.syncQueue.length}
              </p>

              {localState.sessions.length === 0 ? (
                <p style={{ margin: 0, color: "var(--text-muted)" }}>
                  Henüz kayıtlı yürüyüş bulunmuyor.
                </p>
              ) : (
                <div className="kerteriz-history-list" style={{ display: "grid", gap: 10 }}>
                  {localState.sessions.map((session, index) => {
                    const isOpen = expandedSessionIds[session.id] ?? false;
                    const isHighlighted =
                      highlightedSessionId === session.id ||
                      selectedHistorySessionId === session.id;

                    const displayTitle =
                      session.title?.trim() ||
                      `Yürüyüş ${localState.sessions.length - index}`;

                    const sessionRoads = coloredRoads.filter((road) =>
                      (session.matchedRoadIds ?? []).includes(
                        road.roadSegmentId
                      )
                    );

                    return (
                  <div
                    key={`${session.id}_${index}`}
                    ref={(el) => {
                      sessionCardRefs.current[session.id] = el;
                    }}
                    style={{
                      borderRadius: 12,
                      border: isHighlighted
                        ? "2px solid var(--brand-terracotta, #D88A38)"
                        : "1px solid var(--border-warm)",
                      background: "#fbf7f1",
                      overflow: "hidden",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedHistorySessionId(session.id);
                        setHighlightedSessionId(session.id);
                        setExpandedSessionIds((prev) => ({ ...prev, [session.id]: !isOpen }));
                        focusSessionOnMap(session.id);
                      }}
                      style={{
                        width: "100%",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        padding: "10px 12px",
                        background: "transparent",
                        border: "none",
                        cursor: "pointer",
                        textAlign: "left",
                        color: "inherit",
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 14 }}>{displayTitle}</strong>
                        <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                          {formatSessionDate(session.startedAt)}
                        </div>
                      </div>
                      <span style={{ fontSize: 12, fontWeight: 600 }}>
                        {isOpen ? "Kapat ↑" : "Detay ↓"}
                      </span>
                    </button>

                    {isOpen && (
                      <div
                        style={{
                          padding: "10px 12px 12px",
                          borderTop: "1px solid var(--border-warm)",
                          background: "var(--bg-surface)",
                          display: "grid",
                          gap: 10,
                        }}
                      >
                        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                          Başlangıç: {formatSessionTime(session.startedAt)}
                          {session.endedAt ? ` · Bitiş: ${formatSessionTime(session.endedAt)}` : ""}
                          {" · "}
                          {formatSessionDistance(session.distanceMeters)}
                          {" · "}
                          {formatDuration(session.durationSeconds)}
                          {" · "}
                          {session.synced ? "SYNCED" : "QUEUED"}
                        </div>

                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            onClick={() => handleRenameSession(session.id)}
                            className="kerteriz-btn"
                            style={{ padding: "6px 10px", fontSize: 12 }}
                          >
                            Adını Değiştir
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteSession(session.id);
                            }}
                            style={{
                              padding: "6px 10px",
                              backgroundColor: "#FFF5F5",
                              color: "#E34444",
                              border: "1px solid #F2C2C2",
                              borderRadius: 8,
                              cursor: "pointer",
                              fontSize: 12,
                              fontWeight: 600,
                            }}
                          >
                            Sil
                          </button>
                        </div>

                        {sessionRoads.length === 0 ? (
                          <p
                            style={{
                              margin: 0,
                              fontSize: 13,
                              color: "var(--text-muted)",
                            }}
                          >
                            Bu oturuma bağlı yol kaydı bulunamadı.
                          </p>
                        ) : (
                          <ul
                            style={{
                              listStyle: "none",
                              padding: 0,
                              margin: 0,
                              display: "grid",
                              gap: 6,
                            }}
                          >
                            {sessionRoads.map((road) => (
                              <li
                                key={road.roadSegmentId}
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  padding: "8px 10px",
                                  borderRadius: 8,
                                  background: "#fbf7f1",
                                  borderLeft: `5px solid ${road.visual.color}`,
                                  fontSize: 13,
                                }}
                              >
                                <span>{getRoadDisplayName(road.roadName)}</span>
                                <span style={{ fontWeight: 700, color: road.visual.color }}>
                                  {road.sessionCount} oturum
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                );
                  })}
                </div>
              )}
            </section>
          </section>
        )}
      </div>
{activePage === "profile" && (
  <section className="kerteriz-profile-page">
    <section className="kerteriz-panel">
      <div className="kerteriz-profile-header">
        <img
          src={AVATAR_MAP[selectedAvatar]}
          alt="Profil avatarı"
          className="kerteriz-profile-avatar"
        />

        <div>
          <h2>{userSession.username}</h2>
          <p>Kerteriz gezgini</p>
        </div>
      </div>
    </section>

    <section className="kerteriz-profile-stats">
      <div className="kerteriz-panel">
        <span>Toplam Yürüyüş</span>
        <strong>{localState.sessions.length}</strong>
      </div>

      <div className="kerteriz-panel">
        <span>Toplam Mesafe</span>
        <strong>
          {formatSessionDistance(
            localState.sessions.reduce(
              (total, session) => total + session.distanceMeters,
              0
            )
          )}
        </strong>
      </div>

      <div className="kerteriz-panel">
        <span>Toplam Süre</span>
        <strong>
          {formatDuration(
            localState.sessions.reduce(
              (total, session) => total + session.durationSeconds,
              0
            )
          )}
        </strong>
      </div>

      <div className="kerteriz-panel">
        <span>Keşfedilen Yol</span>
        <strong>{coloredRoads.length}</strong>
      </div>
    </section>
    <section className="kerteriz-panel">
      <TurkeyDiscoveryMap
        sessions={localState.sessions}
        pointsBySessionId={localState.pointsBySessionId}
      />
    </section>

    <section className="kerteriz-panel">
      <h3>Gezgin Bilgileri</h3>
      <p>Kullanıcı adı: @{userSession.username}</p>
      <p>Seçili karakter: {selectedAvatar.replace("_", " ")}</p>
      <button
        type="button"
        className="kerteriz-btn"
        onClick={handleLogout}
      >
        Çıkış Yap
      </button>
    </section>
  </section>
)}
      {typeof document !== "undefined" &&
        createPortal(scrollButtons, document.body)}
    </main>
  );
}
export default App;