import { useEffect, useMemo, useRef, useState } from "react";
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
} from "./services/map/leafletMapAdapter";
import { extractCrossedRoadsFromPoints } from "./services/map/roadMatcherService";
import { snapRoutePointsToRoads } from "./services/map/routeGeometryService";
import {
  getStoredAuthSession,
  logoutUser,
  type AuthUserSession,
} from "./services/auth/authService";
import { AuthScreen } from "./presentation/components/AuthScreen";

type WalkDirection = "left" | "right";

interface BackendSessionsResponse {
  ok?: boolean;
  sessions?: WalkingSession[];
  roadVisits?: RoadSegmentVisit[];
}

function formatDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
function formatDateTime(isoString?: string): string {
  if (!isoString) return "-";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function getDirectionalStepConfig(direction: WalkDirection): {
  dLat: number;
  dLon: number;
  roadSegmentId: string;
  roadName: string;
} {
  if (direction === "left") {
    return {
      dLat: -0.00004,
      dLon: -0.00022,
      roadSegmentId: "road_bati_sahil_hatti",
      roadName: "Batı Sahil Yolu",
    };
  }
  return {
    dLat: 0.00004,
    dLon: 0.00022,
    roadSegmentId: "road_dogu_carsi_hatti",
    roadName: "Doğu Çarşı Caddesi",
  };
}

export function App() {
  const [selectedRoadId, setSelectedRoadId] = useState<string | null>(null);
  const [userSession, setUserSession] = useState<AuthUserSession | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [localState, setLocalState] = useState<KerterizLocalState>(() => createEmptyLocalState());
  const [activeSession, setActiveSession] = useState<WalkingSession | null>(null);
  const [rawPoints, setRawPoints] = useState<GpsPoint[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [currentLocation, setCurrentLocation] = useState<CurrentLocationMarkerInput | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>("Konumun kontrol ediliyor...");
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [snappedRoutesById, setSnappedRoutesById] = useState<Record<string, GpsPoint[]>>({});

  useEffect(() => {
    let cancelled = false;
    async function runSnap() {
      const entries = await Promise.all(
        localState.sessions.map(async (session) => {
          const pts = snappedRoutesById[session.id] ?? localState.pointsBySessionId[session.id] ?? [];
          if (pts.length < 2) return [session.id, pts] as const;
          const snapped = await snapRoutePointsToRoads(pts);
          return [session.id, snapped] as const;
        })
      );
      if (cancelled) return;
      const nextMap: Record<string, GpsPoint[]> = {};
      for (const [id, pts] of entries) {
        nextMap[id] = pts;
      }
      setSnappedRoutesById(nextMap);
    }
    void runSnap();
    return () => {
      cancelled = true;
    };
  }, [localState.sessions, localState.pointsBySessionId]);

  const [sessionCrossedRoads, setSessionCrossedRoads] = useState<
    Array<{ roadSegmentId: string; roadName?: string }>
  >([]);

  const stopWatchRef = useRef<(() => void) | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapAdapterRef = useRef<LeafletMapAdapter | null>(null);
  const [expandedSessionIds, setExpandedSessionIds] = useState<Record<string, boolean>>({});
  const [highlightedSessionId, setHighlightedSessionId] = useState<string | null>(null);
  const sessionCardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  function handleSelectSessionFromMap(sessionId: string) {
    setExpandedSessionIds((prev) => ({ ...prev, [sessionId]: true }));
    setHighlightedSessionId(sessionId);
    window.requestAnimationFrame(() => {
      sessionCardRefs.current[sessionId]?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    });
  }

  const accumulatedMsRef = useRef<number>(0);
  const activeSegmentStartMsRef = useRef<number | null>(null);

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

      setLocalState((prev) => {
        const current = prev.sessions.length > 0 ? prev : baseLocal;
        const dbSessions = Array.isArray(data.sessions) ? data.sessions : [];
        const dbRoads = Array.isArray(data.roadVisits) ? data.roadVisits : [];

        // Yerel (henüz sync olmamış veya noktaları olan) oturumlarla DB oturumlarını birleştir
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

        // Yol ziyaretlerinde DB'deki session_count değerini önceliklendir
        const roadMap = new Map<string, RoadSegmentVisit>();
        for (const localR of current.roadVisits) {
          roadMap.set(localR.roadSegmentId, localR);
        }
        for (const dbR of dbRoads) {
          const existingLocal = roadMap.get(dbR.roadSegmentId);
          roadMap.set(dbR.roadSegmentId, {
            roadSegmentId: dbR.roadSegmentId,
            roadName: dbR.roadName ?? existingLocal?.roadName,
            sessionCount: Math.max(dbR.sessionCount, existingLocal?.sessionCount ?? 0),
          });
        }

        return {
          ...current,
          sessions: mergedSessions,
          roadVisits: Array.from(roadMap.values()),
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
      setLocalState(createEmptyLocalState());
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

    rafId = requestAnimationFrame(() => {
      const container = mapContainerRef.current;
      if (!container) return;

      if (!mapAdapterRef.current) {
        mapAdapterRef.current = new LeafletMapAdapter(container);
      }

      mapAdapterRef.current.refreshSize();
      timeoutId = window.setTimeout(() => {
        mapAdapterRef.current?.refreshSize();
      }, 250);
    });

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(timeoutId);
      mapAdapterRef.current?.destroy();
      mapAdapterRef.current = null;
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

  const cleanPoints = useMemo(() => filterGpsPoints(rawPoints), [rawPoints]);
  const liveDistanceMeters = useMemo(
    () => calculateTotalWalkingDistanceMeters(cleanPoints),
    [cleanPoints]
  );

  const coloredRoads: ColoredRoadSegment[] = useMemo(() => {
    return localState.roadVisits.map((visit: RoadSegmentVisit) => ({
      ...visit,
      visual: getRoadVisualState(visit.sessionCount),
    }));
  }, [localState.roadVisits]);

  const selectedRoadDetail = useMemo(() => {
    if (!selectedRoadId) return null;
    const road = localState.roadVisits.find((r) => r.roadSegmentId === selectedRoadId);
    if (!road) return null;

    const visual = getRoadVisualState(road.sessionCount);
    const directSessions = localState.sessions.filter(
      (s) => Array.isArray(s.matchedRoadIds) && s.matchedRoadIds.includes(road.roadSegmentId)
    );
    const passingSessions =
      directSessions.length > 0
        ? directSessions
        : localState.sessions.slice(0, road.sessionCount);

    return {
      road,
      visual,
      passingSessions,
    };
  }, [selectedRoadId, localState.roadVisits, localState.sessions]);
  const mapRoutes: RoutePolylineInput[] = useMemo(() => {
    const roadCountById = new Map<string, number>();
    for (const road of localState.roadVisits) {
      roadCountById.set(road.roadSegmentId, road.sessionCount);
    }

    const fallbackMaxCount =
      localState.roadVisits.length > 0
        ? Math.max(...localState.roadVisits.map((r) => r.sessionCount))
        : 1;

    const completedRoutes: RoutePolylineInput[] = localState.sessions.map((session) => {
      const pts = snappedRoutesById[session.id] ?? localState.pointsBySessionId[session.id] ?? [];
      const ownRoadIds = session.matchedRoadIds ?? [];
      const ownCounts = ownRoadIds
        .map((id) => roadCountById.get(id))
        .filter((count): count is number => typeof count === "number");
      const sessionRoadCount = ownCounts.length > 0 ? Math.max(...ownCounts) : fallbackMaxCount;
      const firstMatchedRoad = ownRoadIds
        .map((id) => localState.roadVisits.find((r) => r.roadSegmentId === id))
        .find(Boolean);
      const visualState = getRoadVisualState(sessionRoadCount);
      return {
        id: session.id,
        points: pts,
        color: visualState.color,
        roadSegmentIds: ownRoadIds,
        label: firstMatchedRoad?.roadName
          ? `${firstMatchedRoad.roadName} (${visualState.colorName})`
          : `${session.id} (${visualState.colorName})`,
      };
    });

    if (cleanPoints.length >= 2) {
      completedRoutes.push({
        id: "active-live-route",
        points: cleanPoints,
        color: "#3287E8",
      });
    }

    return completedRoutes;
  }, [localState.sessions, localState.pointsBySessionId, snappedRoutesById, cleanPoints, localState.roadVisits]);
  useEffect(() => {
    mapAdapterRef.current?.setOnRouteSelect((clickedRoute) => {
      const targetSessionId = clickedRoute.sessionId ?? clickedRoute.id;
      if (targetSessionId && targetSessionId !== "active-live-route") {
        handleSelectSessionFromMap(targetSessionId);
      }
      const matchedId =
        clickedRoute.roadSegmentIds?.find((id) =>
          localState.roadVisits.some((r) => r.roadSegmentId === id)
        ) ?? localState.roadVisits[0]?.roadSegmentId ?? null;
      void matchedId;
    });
  }, [localState.roadVisits]);


  useEffect(() => {
    const lastClean = cleanPoints[cleanPoints.length - 1];
    mapAdapterRef.current?.renderRoutes(mapRoutes, lastClean);
    if (currentLocation) {
      mapAdapterRef.current?.renderCurrentLocation(currentLocation, false);
    }
  }, [mapRoutes, cleanPoints, currentLocation]);

  function handleStart() {
    if (!userSession) return;

    const nowMs = Date.now();
    accumulatedMsRef.current = 0;
    activeSegmentStartMsRef.current = nowMs;

    const newSession = startWalkingSession({
      id: `session_${nowMs}`,
      userId: userSession.userId,
      startedAt: new Date(nowMs).toISOString(),
    });
    setActiveSession(newSession);
    setRawPoints([]);
    setSessionCrossedRoads([]);
    setElapsedSeconds(0);
    setStatusMessage("Oturum başladı — Sola veya Sağa yürüme butonlarıyla adım atabilirsin.");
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

  function handleWalkDirection(direction: WalkDirection) {
    if (!activeSession || activeSession.status !== "active") {
      setStatusMessage("Adım atmak için oturumun ACTIVE durumda olması gerekir.");
      return;
    }

    const lastPoint = rawPoints[rawPoints.length - 1];
    const baseLat = lastPoint ? lastPoint.latitude : currentLocation ? currentLocation.latitude : 40.7654;
    const baseLon = lastPoint ? lastPoint.longitude : currentLocation ? currentLocation.longitude : 29.9408;
    const stepIndex = rawPoints.length + 1;
    const stepCfg = getDirectionalStepConfig(direction);
    const nextTimestampMs = lastPoint ? Date.parse(lastPoint.timestamp) + 15_000 : Date.now();

    const nextPoint: GpsPoint = {
      id: `${activeSession.id}_${direction}_${stepIndex}`,
      sessionId: activeSession.id,
      latitude: baseLat + stepCfg.dLat,
      longitude: baseLon + stepCfg.dLon,
      timestamp: new Date(nextTimestampMs).toISOString(),
      accuracyMeters: 8,
    };

    setRawPoints((prev) => [...prev, nextPoint]);
    setCurrentLocation({
      latitude: nextPoint.latitude,
      longitude: nextPoint.longitude,
      accuracyMeters: nextPoint.accuracyMeters,
    });
    setSessionCrossedRoads((prev) => [
      ...prev,
      { roadSegmentId: stepCfg.roadSegmentId, roadName: stepCfg.roadName },
    ]);
    setElapsedSeconds(computeTotalElapsedSeconds(Date.now()));
    setStatusMessage(
      `${direction === "left" ? "Sola" : "Sağa"} adım eklendi (${stepCfg.roadName}).`
    );
  }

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

    setStatusMessage("Geçilen yollar eşleştiriliyor...");
    const matchedRoadsFromPoints = await extractCrossedRoadsFromPoints(finalCleanPoints);
    const allCrossedRoads = [...sessionCrossedRoads, ...matchedRoadsFromPoints];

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
    setLocalState(createEmptyLocalState());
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
          backgroundColor: "#0f172a",
          color: "#f8fafc",
        }}
      >
        Oturum kontrol ediliyor...
      </main>
    );
  }

  if (!userSession) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }
  return (
    <main
      style={{
        fontFamily: "system-ui, -apple-system, sans-serif",
        padding: 24,
        backgroundColor: "#F7F8FA",
        color: "#20242B",
        minHeight: "100vh",
        maxWidth: 960,
        margin: "0 auto",
      }}
    >
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 12,
          marginBottom: 20,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 28 }}>Kerteriz</h1>
          <p style={{ margin: "6px 0 0", color: "#89919D" }}>{statusMessage}</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 13, color: "#475569", fontWeight: 600 }}>
            @{userSession.username}
          </span>
          <button
            type="button"
            onClick={handleLogout}
            style={{
              padding: "7px 12px",
              backgroundColor: "#FFFFFF",
              color: "#20242B",
              border: "1px solid #D0D5DD",
              borderRadius: 8,
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            Çıkış Yap
          </button>
        </div>
      </header>

      <section
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: 20,
          alignItems: "center",
        }}
      >
        {!activeSession ? (
          <button
            type="button"
            onClick={handleStart}
            style={{
              padding: "10px 18px",
              backgroundColor: "#3287E8",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 8,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Start (Yürüyüş Başlat)
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={handlePauseOrResume}
              style={{
                padding: "10px 16px",
                backgroundColor: "#20242B",
                color: "#FFFFFF",
                border: "none",
                borderRadius: 8,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {activeSession.status === "active" ? "Pause" : "Resume"}
            </button>
            <button
              type="button"
              onClick={() => handleWalkDirection("left")}
              style={{
                padding: "10px 14px",
                backgroundColor: "#FFFFFF",
                color: "#20242B",
                border: "1px solid #D0D5DD",
                borderRadius: 8,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              ← Yürü: Sola
            </button>
            <button
              type="button"
              onClick={() => handleWalkDirection("right")}
              style={{
                padding: "10px 14px",
                backgroundColor: "#FFFFFF",
                color: "#20242B",
                border: "1px solid #D0D5DD",
                borderRadius: 8,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Yürü: Sağa →
            </button>
            <button
              type="button"
              onClick={handleFinish}
              style={{
                padding: "10px 18px",
                backgroundColor: "#E34444",
                color: "#FFFFFF",
                border: "none",
                borderRadius: 8,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Finish (Bitir)
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => locateMe(true)}
          style={{
            padding: "10px 14px",
            backgroundColor: "#FFFFFF",
            color: "#20242B",
            border: "1px solid #D0D5DD",
            borderRadius: 8,
            cursor: "pointer",
          }}
        >
          Konumuma Git
        </button>
      </section>

      <section
        style={{
          backgroundColor: "#FFFFFF",
          padding: 12,
          borderRadius: 12,
          marginBottom: 20,
        }}
      >
        <div
          key={userSession.userId}
          ref={mapContainerRef}
          style={{
            width: "100%",
            height: 340,
            minHeight: 340,
            borderRadius: 8,
            overflow: "hidden",
            position: "relative",
          }}
        />
      </section>

      <section
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: 12,
          marginBottom: 24,
        }}
      >
        <div style={{ backgroundColor: "#FFFFFF", padding: 16, borderRadius: 10 }}>
          <div style={{ fontSize: 12, color: "#89919D" }}>Durum</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
            {activeSession ? activeSession.status.toUpperCase() : "IDLE"}
          </div>
        </div>
        <div style={{ backgroundColor: "#FFFFFF", padding: 16, borderRadius: 10 }}>
          <div style={{ fontSize: 12, color: "#89919D" }}>Süre</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
            {formatDuration(elapsedSeconds)}
          </div>
        </div>
        <div style={{ backgroundColor: "#FFFFFF", padding: 16, borderRadius: 10 }}>
          <div style={{ fontSize: 12, color: "#89919D" }}>Temiz Mesafe</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
            {liveDistanceMeters.toFixed(0)} m
          </div>
        </div>
        <div style={{ backgroundColor: "#FFFFFF", padding: 16, borderRadius: 10 }}>
          <div style={{ fontSize: 12, color: "#89919D" }}>Geçerli GPS Noktası</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
            {cleanPoints.length} / {rawPoints.length}
          </div>
        </div>
      </section>

      <section style={{ backgroundColor: "#FFFFFF", padding: 18, borderRadius: 12, marginBottom: 24 }}>

      
      {selectedRoadDetail && (
        <section
          style={{
            backgroundColor: "#FFFFFF",
            padding: 18,
            borderRadius: 12,
            marginBottom: 24,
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
                Yol Geçiş Geçmişi: {selectedRoadDetail.road.roadName ?? selectedRoadDetail.road.roadSegmentId}
              </h2>
              <p style={{ margin: "4px 0 0", fontSize: 13, color: "#475569" }}>
                Durum:{" "}
                <strong style={{ color: selectedRoadDetail.visual.color }}>
                  {selectedRoadDetail.visual.colorName} ({selectedRoadDetail.visual.color})
                </strong>{" "}
                — Toplam {selectedRoadDetail.road.sessionCount} oturum
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedRoadId(null)}
              style={{
                padding: "6px 10px",
                backgroundColor: "#F7F8FA",
                color: "#20242B",
                border: "1px solid #D0D5DD",
                borderRadius: 6,
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              Kapat
            </button>
          </div>
          {selectedRoadDetail.passingSessions.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: "#89919D" }}>
              Bu yola ait oturum zaman kaydı bulunamadı.
            </p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6, fontSize: 14 }}>
              {selectedRoadDetail.passingSessions.map((sess) => (
                <li key={sess.id}>
                  <strong>{formatDateTime(sess.startedAt)}</strong>
                  {sess.endedAt ? ` → ${formatDateTime(sess.endedAt)}` : ""}{" "}
                  ({sess.distanceMeters.toFixed(0)} m, {formatDuration(sess.durationSeconds)})
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <h2 style={{ margin: "0 0 12px", fontSize: 18 }}>Keşfedilen Yollar (Oturum Sıklığı)</h2>
        {coloredRoads.length === 0 ? (
          <p style={{ margin: 0, color: "#89919D" }}>
            Henüz tamamlanmış oturumlarda kaydedilmiş yol yok. Oturum başlatıp Sola/Sağa yürüme butonlarıyla test edebilirsin.
          </p>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
            {coloredRoads.map((road) => (
              <li
                key={road.roadSegmentId}
                onClick={() => setSelectedRoadId(road.roadSegmentId)}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "10px 12px",
                  borderRadius: 8,
                  backgroundColor: "#F7F8FA",
                  borderLeft: `6px solid ${road.visual.color}`,
                }}
              >
                <div>
                  <strong>{road.roadName ?? road.roadSegmentId}</strong>
                  <span style={{ marginLeft: 8, fontSize: 12, color: "#89919D" }}>
                    ({road.sessionCount} oturum)
                  </span>
                </div>
                <span style={{ fontWeight: 700, color: road.visual.color }}>
                  {road.visual.colorName} ({road.visual.color})
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

            <section style={{ backgroundColor: "#FFFFFF", padding: 18, borderRadius: 12, marginBottom: 24 }}>
        <h2 style={{ margin: "0 0 12px", fontSize: 18 }}>
          Başlat/Bitiş Oturumları (Yol & Süre Kartları)
        </h2>
        {localState.sessions.length === 0 ? (
          <p style={{ margin: 0, color: "#89919D" }}>Henüz tamamlanmış oturum yok.</p>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {localState.sessions.map((session) => {
              const isOpen = expandedSessionIds[session.id] ?? true;
              const isHighlighted = highlightedSessionId === session.id;
              const sessionRoads = coloredRoads.filter((r) =>
                (session.matchedRoadIds ?? []).includes(r.roadSegmentId)
              );

              return (
                <div
                  key={session.id}
                  ref={(el) => {
                    sessionCardRefs.current[session.id] = el;
                  }}
                  style={{
                    borderRadius: 10,
                    border: isHighlighted ? "2px solid #3287E8" : "1px solid #E4E7EC",
                    backgroundColor: "#F7F8FA",
                    overflow: "hidden",
                  }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedSessionIds((prev) => ({ ...prev, [session.id]: !isOpen }))
                    }
                    style={{
                      width: "100%",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "12px 14px",
                      background: "transparent",
                      border: "none",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <div>
                      <strong>{session.id}</strong>
                      <div style={{ fontSize: 12, color: "#89919D", marginTop: 2 }}>
                        {session.startedAt} → {session.endedAt ?? "Devam ediyor"} →{" "}
                        {formatDuration(session.durationSeconds)} → {session.distanceMeters.toFixed(0)} m
                      </div>
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 600, color: "#20242B" }}>
                      {isOpen ? "Kapat ↓" : "Aç ↑"}
                    </span>
                  </button>

                  {isOpen && (
                    <div style={{ padding: "0 14px 14px", borderTop: "1px solid #E4E7EC" }}>
                      {sessionRoads.length === 0 ? (
                        <p style={{ margin: "10px 0 0", fontSize: 13, color: "#89919D" }}>
                          Bu oturuma bağlı yol kaydı bulunamadı.
                        </p>
                      ) : (
                        <ul style={{ listStyle: "none", padding: 0, margin: "10px 0 0", display: "grid", gap: 6 }}>
                          {sessionRoads.map((road) => (
                            <li
                              key={road.roadSegmentId}
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                padding: "8px 10px",
                                borderRadius: 8,
                                backgroundColor: "#FFFFFF",
                                borderLeft: `5px solid ${road.visual.color}`,
                              }}
                            >
                              <span>{road.roadName ?? road.roadSegmentId}</span>
                              <span style={{ fontSize: 12, fontWeight: 700, color: road.visual.color }}>
                                {road.sessionCount} oturum ({road.visual.colorName})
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

<section style={{ backgroundColor: "#FFFFFF", padding: 18, borderRadius: 12 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            marginBottom: 8,
          }}
        >
          <h2 style={{ margin: 0, fontSize: 18 }}>Tamamlanan Oturumlar & Senkron Kuyruğu</h2>
          <button
            type="button"
            onClick={handleSyncQueue}
            disabled={isSyncing || localState.syncQueue.length === 0}
            style={{
              padding: "8px 14px",
              backgroundColor:
                isSyncing || localState.syncQueue.length === 0 ? "#D0D5DD" : "#3287E8",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 8,
              fontWeight: 600,
              cursor:
                isSyncing || localState.syncQueue.length === 0 ? "not-allowed" : "pointer",
            }}
          >
            {isSyncing ? "Senkronize Ediliyor..." : "Kuyruğu Senkronize Et"}
          </button>
        </div>
        <p style={{ margin: "0 0 12px", fontSize: 14, color: "#89919D" }}>
          Toplam Oturum: {localState.sessions.length} | Bekleyen Sync Kuyruğu:{" "}
          {localState.syncQueue.length}
        </p>
        {localState.sessions.length > 0 && (
          <ul style={{ paddingLeft: 18, margin: 0 }}>
            {localState.sessions.map((s, index) => (
              <li key={`${s.id}_${index}`} style={{ marginBottom: 6 }}>
                <strong>{s.id}</strong> — {s.distanceMeters.toFixed(0)} m,{" "}
                {formatDuration(s.durationSeconds)} (synced: {String(s.synced)})
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

export default App;