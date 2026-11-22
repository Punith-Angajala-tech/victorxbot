import { describe, expect, it } from "vitest";
import {
  adaptGraphicsTier,
  chooseGraphicsTier,
  graphicsTierSettings,
} from "../entry/graphics-quality";

const desktop = {
  webglAvailable: true,
  reducedMotion: false,
  deviceMemoryGb: 16,
  hardwareConcurrency: 12,
  maxTextureSize: 16384,
  viewportWidth: 1440,
};

describe("cinematic graphics quality", () => {
  it("falls back when WebGL is unavailable or reduced motion is requested", () => {
    expect(chooseGraphicsTier({ ...desktop, webglAvailable: false }, "auto", "system")).toBe(
      "fallback",
    );
    expect(chooseGraphicsTier(desktop, "ultra", "reduced")).toBe("fallback");
    expect(chooseGraphicsTier({ ...desktop, reducedMotion: true }, "auto", "system")).toBe(
      "fallback",
    );
    expect(chooseGraphicsTier({ ...desktop, reducedMotion: true }, "auto", "full")).toBe("ultra");
  });

  it("uses measured capabilities and respects explicit lower tiers", () => {
    expect(chooseGraphicsTier(desktop, "auto", "system")).toBe("ultra");
    expect(chooseGraphicsTier({ ...desktop, softwareRenderer: true }, "auto", "system")).toBe(
      "performance",
    );
    expect(chooseGraphicsTier({ ...desktop, viewportWidth: 390 }, "auto", "system")).toBe(
      "performance",
    );
    expect(chooseGraphicsTier(desktop, "balanced", "system")).toBe("balanced");
    expect(graphicsTierSettings("performance").particles).toBeLessThan(
      graphicsTierSettings("ultra").particles,
    );
  });

  it("degrades on slow frames, restores only after sustained smooth frames, and keeps fallback fixed", () => {
    expect(adaptGraphicsTier("balanced", 50, 30)).toBe("performance");
    expect(adaptGraphicsTier("performance", 22, 240)).toBe("balanced");
    expect(adaptGraphicsTier("balanced", 22, 20)).toBe("balanced");
    expect(adaptGraphicsTier("fallback", 12, 500)).toBe("fallback");
  });
});
