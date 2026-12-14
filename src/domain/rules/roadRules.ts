export type RoadFrequencyColor = "#3287E8" | "#E66BAF" | "#E34444";

export interface RoadVisualState {
  color: RoadFrequencyColor;
  colorName: "Mavi" | "Pembe" | "Kırmızı";
  sessionCount: number;
}

export function deduplicateSessionRoadSegments(roadSegmentIds: string[]): string[] {
  return Array.from(new Set(roadSegmentIds));
}

export function getRoadVisualState(sessionCount: number): RoadVisualState {
  const safeCount = Math.max(1, Math.floor(sessionCount));

  if (safeCount === 1) {
    return { color: "#3287E8", colorName: "Mavi", sessionCount: 1 };
  }

  if (safeCount === 2) {
    return { color: "#E66BAF", colorName: "Pembe", sessionCount: 2 };
  }

  return { color: "#E34444", colorName: "Kırmızı", sessionCount: safeCount };
}
