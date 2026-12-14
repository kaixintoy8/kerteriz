import { useEffect, useMemo, useRef, useState } from "react";
import type { GpsPoint, RoadSegmentVisit, WalkingSession } from "./domain/models/walkingModel";
import { calculateTotalWalkingDistanceMeters, filterGpsPoints } from "./domain/rules/gpsRules";
import { getRoadVisualState } from "./domain/rules/roadRules";
import {
  finishWalkingSession,
  mergeSessionRoadVisits,
  pauseWalkingSession,
  resumeWalkingSession,
  startWalkingSession,
  type ColoredRoadSegment,
} from "./domain/usecases/walkingSessionUseCases";
import {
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
import { processSyncQueue } from "./services/sync/syncQueueService";

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function App() {
  const [localState, setLocalState] = useState<KerterizLocalState>(() => loadLocalState());
  const [activeSession, setActiveSession] = useState<WalkingSession | null>(null);
  const [rawPoints, setRawPoints] = useState<GpsPoint[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [currentLocation, setCurrentLocation] = useState<CurrentLocationMarkerInput | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>("Konumun kontrol ediliyor...");
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  const stopWatchRef = useRef<(() => void) | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapAdapterRef = useRef<LeafletMapAdapter | null>(null);

  useEffect(() => {
    saveLocalState(localState);
  }, [localState]);

  useEffect(() => {
    if (!mapContainerRef.current) return;
    const adapter = new LeafletMapAdapter(mapContainerRef.current);
    mapAdapterRef.current = adapter;

    return () => {
      adapter.destroy();
      mapAdapterRef.current = null;
    };
  }, []);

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
    locateMe(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!activeSession || activeSession.status !== "active") {
      return;
    }

    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    return () => window.clearInterval(timer);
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

  const mapRoutes: RoutePolylineInput[] = useMemo(() => {
    const completedRoutes: RoutePolylineInput[] = localState.sessions.map((session) => {
      const pts = localState.pointsBySessionId[session.id] ?? [];
      const roadCount = coloredRoads[0]?.sessionCount ?? 1;
      return {
        id: session.id,
        points: pts,
        color: getRoadVisualState(roadCount).color,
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
  }, [localState.sessions, localState.pointsBySessionId, cleanPoints, coloredRoads]);

  useEffect(() => {
    const lastClean = cleanPoints[cleanPoints.length - 1];
    mapAdapterRef.current?.renderRoutes(mapRoutes, lastClean);
    if (currentLocation) {
      mapAdapterRef.current?.renderCurrentLocation(currentLocation, false);
    }
  }, [mapRoutes, cleanPoints, currentLocation]);

  function handleStart() {
    const newSession = startWalkingSession({
      id: `session_${Date.now()}`,
      userId: "local-user-1",
      startedAt: new Date().toISOString(),
    });
    setActiveSession(newSession);
    setRawPoints([]);
    setElapsedSeconds(0);
    setStatusMessage("Oturum başladı — yürüyüş kaydı aktif.");
  }

  function handlePauseOrResume() {
    if (!activeSession) return;

    if (activeSession.status === "active") {
      setActiveSession(pauseWalkingSession(activeSession));
      setStatusMessage("Oturum duraklatıldı.");
    } else if (activeSession.status === "paused") {
      setActiveSession(resumeWalkingSession(activeSession));
      setStatusMessage("Oturum devam ediyor.");
    }
  }

  async function handleFinish() {
    if (!activeSession) return;

    stopWatchRef.current?.();
    stopWatchRef.current = null;

    const { session: completedSession, cleanPoints: finalCleanPoints } = finishWalkingSession({
      session: activeSession,
      rawPoints,
      endedAt: new Date().toISOString(),
      activeDurationSeconds: elapsedSeconds,
    });

    setStatusMessage("Geçilen yollar eşleştiriliyor...");
    const matchedRoadsFromPoints = await extractCrossedRoadsFromPoints(finalCleanPoints);

    const updatedRoadVisits = mergeSessionRoadVisits({
      existingVisits: localState.roadVisits,
      crossedRoadSegmentsInSession: matchedRoadsFromPoints,
    }).map(({ visual: _visual, ...visit }) => visit);

    setLocalState((prev) => {
      const nextState: KerterizLocalState = {
        sessions: [completedSession, ...prev.sessions],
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

    setActiveSession(null);
    setStatusMessage(
      `Oturum tamamlandı (${completedSession.distanceMeters.toFixed(0)} m, ${formatDuration(completedSession.durationSeconds)}).`
    );
  }

  async function handleSyncQueue() {
    if (isSyncing || localState.syncQueue.length === 0) return;

    setIsSyncing(true);
    setStatusMessage("Senkronizasyon kuyruğu işleniyor...");

    const result = await processSyncQueue(localState);

    setLocalState(result.nextState);
    setIsSyncing(false);
    setStatusMessage(
      `Senkronizasyon tamamlandı: ${result.syncedCount} kayıt işlendi, ${result.failedCount} hata.`
    );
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
      <header style={{ marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontSize: 28 }}>Kerteriz</h1>
        <p style={{ margin: "6px 0 0", color: "#89919D" }}>{statusMessage}</p>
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
          ref={mapContainerRef}
          style={{
            width: "100%",
            height: 340,
            borderRadius: 8,
            overflow: "hidden",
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
        <h2 style={{ margin: "0 0 12px", fontSize: 18 }}>Keşfedilen Yollar (Oturum Sıklığı)</h2>
        {coloredRoads.length === 0 ? (
          <p style={{ margin: 0, color: "#89919D" }}>
            Henüz tamamlanmış oturumlarda kaydedilmiş yol yok. Oturum başlatıp yürüyerek test edebilirsin.
          </p>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
            {coloredRoads.map((road) => (
              <li
                key={road.roadSegmentId}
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
            {localState.sessions.map((s) => (
              <li key={s.id} style={{ marginBottom: 6 }}>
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