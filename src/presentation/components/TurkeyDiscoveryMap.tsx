
import { useEffect, useMemo, useState } from "react";
import type { GpsPoint, WalkingSession } from "../../domain/models/walkingModel";

interface GeoFeature {
  properties: {
    il_adi: string;
    plaka: number;
    il_kodu: string;
  };
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: number[][][][] | number[][][];
  };
}

interface GeoData {
  features: GeoFeature[];
}

interface Props {
  sessions: WalkingSession[];
  pointsBySessionId: Record<string, GpsPoint[]>;
}

interface Province {
  name: string;
  plate: number;
  path: string;
  discovered: boolean;
}

const WIDTH = 800;
const HEIGHT = 440;
const PADDING = 24;
const MIN_ACCURACY_METERS = 50;
const MIN_POINTS = 3;

function pointInRing(
  longitude: number,
  latitude: number,
  ring: number[][]
): boolean {
  let inside = false;

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];

    const intersects =
      yi > latitude !== yj > latitude &&
      longitude <
        ((xj - xi) * (latitude - yi)) / (yj - yi) + xi;

    if (intersects) inside = !inside;
  }

  return inside;
}

function pointInPolygon(
  longitude: number,
  latitude: number,
  polygon: number[][][]
): boolean {
  if (!polygon.length || !pointInRing(longitude, latitude, polygon[0])) {
    return false;
  }

  for (let i = 1; i < polygon.length; i++) {
    if (pointInRing(longitude, latitude, polygon[i])) {
      return false;
    }
  }

  return true;
}

function pointInFeature(
  longitude: number,
  latitude: number,
  feature: GeoFeature
): boolean {
  const polygons =
    feature.geometry.type === "Polygon"
      ? [feature.geometry.coordinates as number[][][]]
      : (feature.geometry.coordinates as number[][][][]);

  return polygons.some((polygon) =>
    pointInPolygon(longitude, latitude, polygon)
  );
}

function getPolygons(feature: GeoFeature): number[][][][] {
  return feature.geometry.type === "Polygon"
    ? [feature.geometry.coordinates as number[][][]]
    : (feature.geometry.coordinates as number[][][][]);
}

function getAllCoordinates(features: GeoFeature[]) {
  const result: number[][] = [];

  for (const feature of features) {
    for (const polygon of getPolygons(feature)) {
      for (const ring of polygon) {
        result.push(...ring);
      }
    }
  }

  return result;
}

export function TurkeyDiscoveryMap({
  sessions,
  pointsBySessionId,
}: Props) {
  const [geoData, setGeoData] = useState<GeoData | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    fetch("/data/turkiye_iller.geojson")
      .then((response) => {
        if (!response.ok) {
          throw new Error("Harita verisi yüklenemedi.");
        }
        return response.json();
      })
      .then((data: GeoData) => {
        if (!cancelled) setGeoData(data);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const discoveredPlates = useMemo(() => {
    const discovered = new Set<number>();

    if (!geoData) return discovered;

    const completedSessions = sessions.filter(
      (session) => session.status === "completed"
    );

    for (const session of completedSessions) {
      const points = pointsBySessionId[session.id] ?? [];

      const validPoints = points.filter(
        (point) =>
          Number.isFinite(point.latitude) &&
          Number.isFinite(point.longitude) &&
          point.latitude >= 35 &&
          point.latitude <= 43 &&
          point.longitude >= 25 &&
          point.longitude <= 46 &&
          Number.isFinite(point.accuracyMeters) &&
          point.accuracyMeters <= MIN_ACCURACY_METERS
      );

      for (const feature of geoData.features) {
        if (discovered.has(feature.properties.plaka)) continue;

        let matchingPoints = 0;

        for (const point of validPoints) {
          if (
            pointInFeature(
              point.longitude,
              point.latitude,
              feature
            )
          ) {
            matchingPoints++;
          }

          if (matchingPoints >= MIN_POINTS) {
            discovered.add(feature.properties.plaka);
            break;
          }
        }
      }
    }

    return discovered;
  }, [geoData, sessions, pointsBySessionId]);

  const provinces = useMemo<Province[]>(() => {
    if (!geoData) return [];

    const allCoordinates = getAllCoordinates(geoData.features);
    const bounds = allCoordinates.reduce(
    (result, point) => ({
        minLon: Math.min(result.minLon, point[0]),
        maxLon: Math.max(result.maxLon, point[0]),
        minLat: Math.min(result.minLat, point[1]),
        maxLat: Math.max(result.maxLat, point[1]),
    }),
    {
        minLon: Infinity,
        maxLon: -Infinity,
        minLat: Infinity,
        maxLat: -Infinity,
    }
    );

    const { minLon, maxLon, minLat, maxLat } = bounds;

    const scale = Math.min(
      (WIDTH - PADDING * 2) / (maxLon - minLon),
      (HEIGHT - PADDING * 2) / (maxLat - minLat)
    );

    const offsetX =
      (WIDTH - (maxLon - minLon) * scale) / 2;
    const offsetY =
      (HEIGHT - (maxLat - minLat) * scale) / 2;

    const project = (point: number[]) => {
      const x = offsetX + (point[0] - minLon) * scale;
      const y = HEIGHT - offsetY - (point[1] - minLat) * scale;
      return [x, y];
    };

    return geoData.features.map((feature) => {
      const path = getPolygons(feature)
        .map((polygon) =>
          polygon
            .map((ring) =>
              ring
                .map((point, index) => {
                  const [x, y] = project(point);
                  return `${index === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`;
                })
                .join(" ") + " Z"
            )
            .join(" ")
        )
        .join(" ");

      return {
        name: feature.properties.il_adi,
        plate: feature.properties.plaka,
        path,
        discovered: discoveredPlates.has(feature.properties.plaka),
      };
    });
  }, [geoData, discoveredPlates]);

  if (error) {
    return (
      <div className="kerteriz-turkey-error">
        Türkiye haritası yüklenemedi. Lütfen sayfayı yenileyin.
      </div>
    );
  }

  if (!geoData) {
    return (
      <div className="kerteriz-turkey-loading">
        Türkiye haritası hazırlanıyor...
      </div>
    );
  }

  const discoveredCount = discoveredPlates.size;
  const percentage = Math.round((discoveredCount / 81) * 100);

  return (
    <section className="kerteriz-turkey-discovery">
      <div className="kerteriz-turkey-heading">
        <div>
          <h3>Türkiye Keşif Haritam</h3>
          <p>Adım attığın şehirleri haritanda renklendir.</p>
        </div>

        <div className="kerteriz-turkey-count">
          <strong>{discoveredCount} / 81</strong>
          <span>İl keşfedildi</span>
        </div>
      </div>

      <div className="kerteriz-turkey-progress">
        <div style={{ width: `${percentage}%` }} />
      </div>

      <p className="kerteriz-turkey-percentage">
        Türkiye'nin %{percentage}'ini keşfettin.
      </p>

      <div className="kerteriz-turkey-map">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-label="Keşfedilen illerin renklendirildiği Türkiye haritası"
        >
          {provinces.map((province) => (
            <path
              key={province.plate}
              d={province.path}
              className={
                province.discovered
                  ? "kerteriz-province discovered"
                  : "kerteriz-province"
              }
            >
              <title>
                {province.name}
                {province.discovered
                  ? " · Keşfedildi"
                  : " · Henüz keşfedilmedi"}
              </title>
            </path>
          ))}
        </svg>
      </div>

      <div className="kerteriz-turkey-legend">
        <span>
          <i className="discovered" /> Keşfedilen iller
        </span>
        <span>
          <i /> Henüz keşfedilmeyen iller
        </span>
      </div>

      <div className="kerteriz-discovered-cities">
        <h4>Keşfedilen Şehirler</h4>

        {discoveredCount === 0 ? (
          <p>
            Henüz keşfedilmiş bir şehir yok. İlk yürüyüşünü
            tamamladığında şehirlerin burada görünecek!
          </p>
        ) : (
          <div className="kerteriz-city-list">
            {provinces
              .filter((province) => province.discovered)
              .sort((a, b) => a.name.localeCompare(b.name, "tr"))
              .map((province) => (
                <span key={province.plate}>
                  {province.name}
                </span>
              ))}
          </div>
        )}
      </div>

      <p className="kerteriz-turkey-attribution">
        Harita verisi: © OpenStreetMap katkıcıları · ODbL 1.0
      </p>
    </section>
  );
}

export default TurkeyDiscoveryMap;
