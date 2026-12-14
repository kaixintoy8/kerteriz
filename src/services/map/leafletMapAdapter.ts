import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { GpsPoint } from "../../domain/models/walkingModel";

export interface RoutePolylineInput {
  id: string;
  points: GpsPoint[];
  color: string;
}

export interface CurrentLocationMarkerInput {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
}

export class LeafletMapAdapter {
  private map: L.Map;
  private routeLayerGroup: L.LayerGroup;
  private locationLayerGroup: L.LayerGroup;

  constructor(container: HTMLElement, center: [number, number] = [40.7654, 29.9408], zoom = 15) {
    this.map = L.map(container, {
      center,
      zoom,
      zoomControl: true,
    });

    const apiKey = (import.meta.env.VITE_MAP_API_KEY as string | undefined)?.trim();

    if (apiKey && apiKey !== "BURAYA_API_KEY_YAZ") {
      L.tileLayer(
        `https://api.maptiler.com/maps/dataviz-light/256/{z}/{x}/{y}.png?key=${encodeURIComponent(apiKey)}`,
        {
          attribution: "&copy; MapTiler &copy; OpenStreetMap contributors",
          tileSize: 256,
          maxZoom: 20,
        }
      ).addTo(this.map);
    } else {
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(this.map);
    }

    this.routeLayerGroup = L.layerGroup().addTo(this.map);
    this.locationLayerGroup = L.layerGroup().addTo(this.map);
  }

  public renderCurrentLocation(location: CurrentLocationMarkerInput | null, shouldCenter = false): void {
    this.locationLayerGroup.clearLayers();
    if (!location) return;

    if (location.accuracyMeters && location.accuracyMeters > 0) {
      L.circle([location.latitude, location.longitude], {
        radius: Math.min(location.accuracyMeters, 250),
        color: "#3287E8",
        weight: 1,
        opacity: 0.35,
        fillColor: "#3287E8",
        fillOpacity: 0.1,
      }).addTo(this.locationLayerGroup);
    }

    L.circleMarker([location.latitude, location.longitude], {
      radius: 8,
      color: "#FFFFFF",
      weight: 2.5,
      fillColor: "#3287E8",
      fillOpacity: 1,
    })
      .bindTooltip("Senin konumun")
      .addTo(this.locationLayerGroup);

    if (shouldCenter) {
      this.map.setView([location.latitude, location.longitude], Math.max(this.map.getZoom(), 15), {
        animate: true,
      });
    }
  }

  public renderRoutes(routes: RoutePolylineInput[], focusLastPoint?: GpsPoint): void {
    this.routeLayerGroup.clearLayers();

    for (const route of routes) {
      if (route.points.length < 2) continue;

      const latLngs: L.LatLngExpression[] = route.points.map((p) => [p.latitude, p.longitude]);
      L.polyline(latLngs, {
        color: route.color,
        weight: 5,
        opacity: 0.92,
      }).addTo(this.routeLayerGroup);
    }

    if (focusLastPoint) {
      this.map.panTo([focusLastPoint.latitude, focusLastPoint.longitude], { animate: true });
    }
  }

  public destroy(): void {
    this.map.remove();
  }
}