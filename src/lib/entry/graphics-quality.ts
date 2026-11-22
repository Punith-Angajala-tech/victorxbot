import type { GraphicsPreference, MotionPreference } from "./preferences";

export type GraphicsTier = "ultra" | "high" | "balanced" | "performance" | "fallback";

export interface DeviceCapabilities {
  webglAvailable: boolean;
  reducedMotion: boolean;
  deviceMemoryGb: number | null;
  hardwareConcurrency: number | null;
  maxTextureSize: number;
  viewportWidth: number;
  softwareRenderer?: boolean;
}

const TIERS: GraphicsTier[] = ["ultra", "high", "balanced", "performance", "fallback"];

export function chooseGraphicsTier(
  capability: DeviceCapabilities,
  preference: GraphicsPreference,
  motion: MotionPreference,
): GraphicsTier {
  const reducedMotion = motion === "reduced" || (motion === "system" && capability.reducedMotion);
  if (!capability.webglAvailable || reducedMotion) {
    return "fallback";
  }

  if (preference !== "auto") return preference;
  if (capability.softwareRenderer === true) return "performance";
  if (
    capability.viewportWidth < 680 ||
    (capability.deviceMemoryGb !== null && capability.deviceMemoryGb <= 4) ||
    (capability.hardwareConcurrency !== null && capability.hardwareConcurrency <= 4) ||
    capability.maxTextureSize < 4096
  ) {
    return "performance";
  }
  if (
    capability.deviceMemoryGb !== null &&
    capability.deviceMemoryGb >= 12 &&
    capability.hardwareConcurrency !== null &&
    capability.hardwareConcurrency >= 8 &&
    capability.maxTextureSize >= 8192
  ) {
    return "ultra";
  }
  return "balanced";
}

export function adaptGraphicsTier(
  current: GraphicsTier,
  averageFrameMs: number,
  stableFrameCount: number,
): GraphicsTier {
  if (current === "fallback") return current;
  if (!Number.isFinite(averageFrameMs) || averageFrameMs < 0) return current;
  const index = TIERS.indexOf(current);
  if (averageFrameMs >= 45) return TIERS[Math.min(TIERS.length - 1, index + 1)] ?? current;
  if (averageFrameMs <= 24 && stableFrameCount >= 240) {
    return TIERS[Math.max(0, index - 1)] ?? current;
  }
  return current;
}

export function graphicsTierSettings(tier: GraphicsTier) {
  switch (tier) {
    case "ultra":
      return { dpr: 1.75, particles: 220, ringSegments: 128, bloom: true };
    case "high":
      return { dpr: 1.5, particles: 160, ringSegments: 96, bloom: true };
    case "balanced":
      return { dpr: 1.25, particles: 96, ringSegments: 72, bloom: false };
    case "performance":
      return { dpr: 1, particles: 36, ringSegments: 48, bloom: false };
    case "fallback":
      return { dpr: 1, particles: 0, ringSegments: 0, bloom: false };
  }
}
