
export type RoadFrequencyColor = "#8B9A68" | "#D99A52" | "#B9654D";

export interface RoadVisualState {
  color: RoadFrequencyColor;
  colorName: "Adaçayı Yeşili" | "Bal Kehribarı" | "Kiremit";
  sessionCount: number;
}

export function deduplicateSessionRoadSegments(roadSegmentIds: string[]): string[] {
  return Array.from(new Set(roadSegmentIds));
}

export function getRoadVisualState(sessionCount: number): RoadVisualState {
  const safeCount = Math.max(1, Math.floor(sessionCount));

  if (safeCount === 1) {
    return {
      color: "#8B9A68",
      colorName: "Adaçayı Yeşili",
      sessionCount: 1,
    };
  }

  if (safeCount === 2) {
    return {
      color: "#D99A52",
      colorName: "Bal Kehribarı",
      sessionCount: 2,
    };
  }

  return {
    color: "#B9654D",
    colorName: "Kiremit",
    sessionCount: safeCount,
  };
}
