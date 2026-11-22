export type EntryBeat = "void" | "energy" | "reveal" | "intelligence" | "initializing" | "arrival";

export interface SceneFrameMetrics {
  averageFrameMs: number;
  drawCalls: number;
  triangles: number;
}
