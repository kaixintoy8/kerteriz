import type { GpsPoint } from "../../domain/models/walkingModel";

export interface WatchPositionCallbacks {
  onPoint: (point: GpsPoint) => void;
  onError?: (errorMessage: string) => void;
}

export function isGeolocationSupported(): boolean {
  return typeof navigator !== "undefined" && "geolocation" in navigator;
}

export function watchWalkingLocation(
  sessionId: string,
  callbacks: WatchPositionCallbacks
): () => void {
  if (!isGeolocationSupported()) {
    callbacks.onError?.("Tarayıcı konum (Geolocation) özelliğini desteklemiyor.");
    return () => {};
  }

  const watchId = navigator.geolocation.watchPosition(
    (position) => {
      const point: GpsPoint = {
        id: `${sessionId}_${position.timestamp}_${Math.random().toString(36).slice(2, 7)}`,
        sessionId,
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        timestamp: new Date(position.timestamp).toISOString(),
        accuracyMeters: position.coords.accuracy,
      };
      callbacks.onPoint(point);
    },
    (err) => {
      callbacks.onError?.(err.message || "Konum alınırken bir hata oluştu.");
    },
    {
      enableHighAccuracy: true,
      maximumAge: 2000,
      timeout: 10000,
    }
  );

  return () => {
    navigator.geolocation.clearWatch(watchId);
  };
}