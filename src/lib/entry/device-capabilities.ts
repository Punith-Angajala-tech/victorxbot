import type { DeviceCapabilities } from "./graphics-quality";

/** Browser-only probe of WebGL and device limits used to pick a graphics tier. */
export function probeDeviceCapabilities(): DeviceCapabilities {
  const testCanvas = document.createElement("canvas");
  const context = testCanvas.getContext("webgl2") ?? testCanvas.getContext("webgl");
  const maxTextureSize = context?.getParameter(context.MAX_TEXTURE_SIZE) ?? 0;
  const debugInfo = context?.getExtension("WEBGL_debug_renderer_info") as {
    UNMASKED_RENDERER_WEBGL?: number;
  } | null;
  const renderer =
    context && debugInfo?.UNMASKED_RENDERER_WEBGL !== undefined
      ? String(context.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)).toLowerCase()
      : "";
  const softwareRenderer = /swiftshader|llvmpipe|software renderer|mesa.*cpu/.test(renderer);
  context?.getExtension("WEBGL_lose_context")?.loseContext();
  const navigatorWithMemory = navigator as Navigator & { deviceMemory?: number };
  return {
    webglAvailable: context !== null,
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    deviceMemoryGb:
      typeof navigatorWithMemory.deviceMemory === "number"
        ? navigatorWithMemory.deviceMemory
        : null,
    hardwareConcurrency:
      typeof navigator.hardwareConcurrency === "number" ? navigator.hardwareConcurrency : null,
    maxTextureSize,
    viewportWidth: window.innerWidth,
    softwareRenderer,
  };
}
