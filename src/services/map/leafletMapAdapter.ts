import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { GpsPoint } from "../../domain/models/walkingModel";

export interface RoutePolylineInput {
  id: string;
  sessionId?: string;
  points: GpsPoint[];
  color: string;
  roadSegmentIds?: string[];
  label?: string;
}
export type RoadGeometryCoordinates =
  | {
      type: "LineString";
      coordinates: number[][];
    }
  | {
      type: "MultiLineString";
      coordinates: number[][][];
    };

export interface RoadGeometryInput {
  roadSegmentId: string;
  roadName?: string;
  sessionCount: number;
  geometry: RoadGeometryCoordinates;
  color: string;
}

export interface CurrentLocationMarkerInput {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
}

export class LeafletMapAdapter {
  private map: L.Map;
  private tileLayer: L.GridLayer;
  private routeLayerGroup: L.LayerGroup;
  private roadLayerGroup: L.LayerGroup;
  private locationLayerGroup: L.LayerGroup;
  private resizeObserver: ResizeObserver | null = null;
  private onRouteSelect?: (route: RoutePolylineInput) => void;

  constructor(
    container: HTMLElement,
    center: [number, number] = [40.7654, 29.9408],
    zoom = 15,
    onRouteSelect?: (route: RoutePolylineInput) => void
  ) {
    this.onRouteSelect = onRouteSelect;

    this.map = L.map(container, {
      center,
      zoom,
      zoomControl: true,
      fadeAnimation: false,
      zoomAnimation: false,
      markerZoomAnimation: false,
    });

    const mapApiKey = (import.meta.env.VITE_MAP_API_KEY as string | undefined)?.trim();

    const TileGridLayer = L.GridLayer.extend({
      createTile(coords: L.Coords) {
        const img = document.createElement("img");
        img.alt = "";
        img.decoding = "async";
        img.loading = "eager";
        img.style.width = "256px";
        img.style.height = "256px";
        img.style.display = "block";
        img.src = mapApiKey
          ? `https://api.maptiler.com/maps/dataviz-light/256/${coords.z}/${coords.x}/${coords.y}.png?key=${encodeURIComponent(mapApiKey)}`
          : `https://tile.openstreetmap.org/${coords.z}/${coords.x}/${coords.y}.png`;
        return img;
      },
    });

    this.tileLayer = new (TileGridLayer as unknown as {
      new (options?: L.GridLayerOptions): L.GridLayer;
    })({
      tileSize: 256,
      maxZoom: 19,
      updateWhenIdle: false,
      keepBuffer: 2,
    });

    this.tileLayer.addTo(this.map);

    this.routeLayerGroup = L.layerGroup().addTo(this.map);
    this.roadLayerGroup = L.layerGroup().addTo(this.map);
    this.locationLayerGroup = L.layerGroup().addTo(this.map);

    const refresh = () => {
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        this.map.invalidateSize({ animate: false });
        this.tileLayer.redraw();
      }
    };

    this.resizeObserver = new ResizeObserver(refresh);
    this.resizeObserver.observe(container);

    requestAnimationFrame(() => {
      refresh();
      window.setTimeout(refresh, 150);
      window.setTimeout(refresh, 500);
    });
  }

  public setOnRouteSelect(handler?: (route: RoutePolylineInput) => void): void {
    this.onRouteSelect = handler;
  }

  public refreshSize(): void {
    this.map.invalidateSize({ animate: false });
    this.tileLayer.redraw();
  }

  public renderCurrentLocation(location: CurrentLocationMarkerInput | null, shouldCenter = false): void {
    this.locationLayerGroup.clearLayers();
    if (!location) return;

    this.map.invalidateSize({ animate: false });

    if (location.accuracyMeters && location.accuracyMeters > 0) {
      L.circle([location.latitude, location.longitude], {
        radius: Math.min(location.accuracyMeters, 250),
        color: "#3287E8",
        weight: 1,
        opacity: 0.35,
        fillColor: "#3287E8",
        fillOpacity: 0.1,
        interactive: false,
      }).addTo(this.locationLayerGroup);
    }

    L.circleMarker([location.latitude, location.longitude], {
      radius: 8,
      color: "#FFFFFF",
      weight: 2.5,
      fillColor: "#3287E8",
      fillOpacity: 1,
      interactive: false,
    }).addTo(this.locationLayerGroup);

    if (shouldCenter) {
      this.map.setView([location.latitude, location.longitude], Math.max(this.map.getZoom(), 15), {
        animate: false,
      });
    }
  }
    
public renderRoadGeometries(
  roads: RoadGeometryInput[],
  selectedRoadId?: string | null
): void {
  this.roadLayerGroup.clearLayers();

  for (const road of roads) {
    const isSelected = selectedRoadId === road.roadSegmentId;
    const hasSelection = Boolean(selectedRoadId);

    const lineSets =
      road.geometry.type === "LineString"
        ? [road.geometry.coordinates]
        : road.geometry.coordinates;

    for (const coords of lineSets) {
      if (coords.length < 2) continue;

      const latLngs: L.LatLngExpression[] = coords.map(([lng, lat]) => [
        lat,
        lng,
      ]);

      const line = L.polyline(latLngs, {
        color: road.color,
        weight: isSelected ? 10 : 6,
        opacity: isSelected ? 1 : hasSelection ? 0.35 : 0.95,
        lineCap: "round",
        lineJoin: "round",
      });

      line.bindTooltip(
        `${road.roadName ?? "Yol"} (${road.sessionCount} geçiş)`
      );

      line.addTo(this.roadLayerGroup);

      if (isSelected) {
        line.bringToFront();
      }
    }
  }
}

  public renderRoutes(routes: RoutePolylineInput[], focusLastPoint?: GpsPoint): void {
    this.routeLayerGroup.clearLayers();

    for (const route of routes) {
      if (route.points.length < 2) continue;

      const isLiveRoute = route.id === "active-live-route";
      const latLngs: L.LatLngExpression[] = route.points.map((p) => [p.latitude, p.longitude]);
      const polyline = L.polyline(latLngs, {
        color: route.color,
        weight: isLiveRoute ? 4 : 8,
        opacity: isLiveRoute ? 0.85 : 0.92,
        dashArray: isLiveRoute ? "8 6" : undefined,
        interactive: !isLiveRoute,
      });

      if (route.label) {
        polyline.bindTooltip(
          isLiveRoute ? route.label : `${route.label} (detay için tıkla)`
        );
      }

      if (!isLiveRoute) {
        polyline.on("click", (e: L.LeafletMouseEvent) => {
          L.DomEvent.stopPropagation(e);
          this.onRouteSelect?.(route);
        });
      }

      polyline.addTo(this.routeLayerGroup);
      polyline.bringToFront();
    }

    if (focusLastPoint) {
      this.map.panTo([focusLastPoint.latitude, focusLastPoint.longitude], { animate: false });
    }
  }

  
  public focusRoutePoints(points: GpsPoint[]): void {
    const valid = points.filter(
      (p) => typeof p.latitude === "number" && typeof p.longitude === "number"
    );
    if (valid.length === 0) return;
    this.map.invalidateSize({ animate: false });
    if (valid.length === 1) {
      this.map.setView([valid[0].latitude, valid[0].longitude], Math.max(this.map.getZoom(), 16), {
        animate: false,
      });
      return;
    }
    const bounds = L.latLngBounds(valid.map((p) => [p.latitude, p.longitude] as [number, number]));
    if (bounds.isValid()) {
      this.map.fitBounds(bounds, { padding: [36, 36], maxZoom: 17, animate: false });
    }
  }

  public destroy(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.map.remove();
  }
}