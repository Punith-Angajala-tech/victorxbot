import { Environment, Lightformer } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  DataTexture,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  MathUtils,
  Points,
  PointLight,
  RepeatWrapping,
  RGBAFormat,
  Shape,
  Vector2,
} from "three";
import { resolveCssColor } from "@/lib/css-color";
import {
  adaptGraphicsTier,
  graphicsTierSettings,
  type GraphicsTier,
} from "@/lib/entry/graphics-quality";
import type { EntryBeat, SceneFrameMetrics } from "@/lib/entry/scene-types";

export interface CinematicSceneProps {
  tier: Exclude<GraphicsTier, "fallback">;
  onBeatChange: (beat: EntryBeat) => void;
  onFirstFrame: () => void;
  onQualityChange: (tier: GraphicsTier, metrics: SceneFrameMetrics) => void;
}

const BEATS: EntryBeat[] = ["void", "energy", "reveal", "intelligence", "initializing", "arrival"];
const BEAT_DURATION_MS = 3_900;

interface SceneColors {
  background: string;
  titanium: string;
  silver: string;
  crimson: string;
  gold: string;
  blue: string;
}

function makeBrushedRoughnessMap(): DataTexture {
  const size = 128;
  const bytes = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain = 145 + Math.sin(y * 1.71) * 20 + Math.sin(x * 0.11 + y * 0.37) * 9;
      const index = (y * size + x) * 4;
      const channel = Math.max(0, Math.min(255, Math.round(grain)));
      bytes[index] = channel;
      bytes[index + 1] = channel;
      bytes[index + 2] = channel;
      bytes[index + 3] = 255;
    }
  }
  const texture = new DataTexture(bytes, size, size, RGBAFormat);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(3, 3);
  texture.needsUpdate = true;
  return texture;
}

function makeParticlePositions(count: number): Float32Array {
  const positions = new Float32Array(count * 3);
  for (let index = 0; index < count; index++) {
    const angle = index * 2.399963229728653;
    const radius = 3.2 + (index % 19) * 0.19;
    const depth = ((index * 37) % 31) / 4 - 3.8;
    positions[index * 3] = Math.cos(angle) * radius;
    positions[index * 3 + 1] = Math.sin(angle) * radius * 0.68;
    positions[index * 3 + 2] = depth;
  }
  return positions;
}

function makeVXGeometries(): [ExtrudeGeometry, ExtrudeGeometry, ExtrudeGeometry, ExtrudeGeometry] {
  const polygon = (points: Array<[number, number]>) => {
    const shape = new Shape();
    const first = points[0];
    if (!first) return shape;
    shape.moveTo(first[0], first[1]);
    for (const [x, y] of points.slice(1)) shape.lineTo(x, y);
    shape.closePath();
    return shape;
  };

  const vLeft = polygon([
    [-1.45, 0.78],
    [-1.1, 0.78],
    [-0.66, -0.98],
    [-1.0, -0.98],
  ]);
  const vRight = polygon([
    [-1.0, -0.98],
    [-0.66, -0.98],
    [-0.2, 0.78],
    [-0.55, 0.78],
  ]);
  const slashUp = polygon([
    [0.15, -0.96],
    [0.5, -0.96],
    [1.35, 0.78],
    [1.0, 0.78],
  ]);
  const slashDown = polygon([
    [0.15, 0.78],
    [0.5, 0.78],
    [1.35, -0.96],
    [1.0, -0.96],
  ]);

  const extrude = (shape: Shape) =>
    new ExtrudeGeometry(shape, {
      depth: 0.2,
      steps: 1,
      bevelEnabled: true,
      bevelSegments: 4,
      bevelSize: 0.045,
      bevelThickness: 0.035,
    });
  return [extrude(vLeft), extrude(vRight), extrude(slashUp), extrude(slashDown)];
}

function useSceneColors() {
  const [colors, setColors] = useState<SceneColors | null>(null);
  useEffect(() => {
    setColors({
      background: resolveCssColor("--background"),
      titanium: resolveCssColor("--muted-foreground"),
      silver: resolveCssColor("--foreground"),
      crimson: resolveCssColor("--primary"),
      gold: resolveCssColor("--warning"),
      blue: resolveCssColor("--info"),
    });
  }, []);
  return colors;
}

function VXCoreEmblem({ colors }: { colors: SceneColors }) {
  const groupRef = useRef<Group | null>(null);
  const [vLeftGeometry, vRightGeometry, slashUpGeometry, slashDownGeometry] = useMemo(
    makeVXGeometries,
    [],
  );
  const hovered = useRef(false);
  const pulseAt = useRef(0);

  useEffect(
    () => () => {
      vLeftGeometry.dispose();
      vRightGeometry.dispose();
      slashUpGeometry.dispose();
      slashDownGeometry.dispose();
    },
    [vLeftGeometry, vRightGeometry, slashUpGeometry, slashDownGeometry],
  );

  useFrame(({ pointer }, delta) => {
    const group = groupRef.current;
    if (!group) return;
    const elapsed = performance.now() - pulseAt.current;
    const pulse = pulseAt.current === 0 ? 0 : Math.max(0, 1 - elapsed / 760);
    const attention = hovered.current ? 1 : 0;
    const targetScale = 1 + attention * 0.035 + pulse * 0.075;
    group.scale.setScalar(MathUtils.damp(group.scale.x, targetScale, 5, delta));
    group.rotation.y = MathUtils.damp(group.rotation.y, pointer.x * 0.11, 3.4, delta);
    group.rotation.x = MathUtils.damp(group.rotation.x, -pointer.y * 0.06, 3.4, delta);
  });

  return (
    <group
      ref={groupRef}
      onPointerEnter={(event) => {
        event.stopPropagation();
        hovered.current = true;
      }}
      onPointerLeave={(event) => {
        event.stopPropagation();
        hovered.current = false;
      }}
      onClick={(event) => {
        event.stopPropagation();
        pulseAt.current = performance.now();
      }}
    >
      <mesh position={[0, 0, -0.14]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[1.52, 1.52, 0.14, 96, 1, false]} />
        <meshPhysicalMaterial
          color={colors.titanium}
          metalness={0.9}
          roughness={0.25}
          clearcoat={0.72}
          clearcoatRoughness={0.24}
        />
      </mesh>
      <mesh geometry={vLeftGeometry}>
        <meshPhysicalMaterial
          color={colors.silver}
          metalness={0.94}
          roughness={0.21}
          clearcoat={0.9}
          clearcoatRoughness={0.18}
        />
      </mesh>
      <mesh geometry={vRightGeometry}>
        <meshPhysicalMaterial
          color={colors.silver}
          metalness={0.94}
          roughness={0.21}
          clearcoat={0.9}
          clearcoatRoughness={0.18}
        />
      </mesh>
      <mesh geometry={slashUpGeometry}>
        <meshPhysicalMaterial
          color={colors.silver}
          metalness={0.94}
          roughness={0.21}
          clearcoat={0.9}
          clearcoatRoughness={0.18}
        />
      </mesh>
      <mesh geometry={slashDownGeometry}>
        <meshPhysicalMaterial
          color={colors.silver}
          metalness={0.94}
          roughness={0.21}
          clearcoat={0.9}
          clearcoatRoughness={0.18}
        />
      </mesh>
      <mesh geometry={vLeftGeometry} position={[0, 0, 0.13]} scale={0.98}>
        <meshBasicMaterial
          color={colors.crimson}
          transparent
          opacity={0.1}
          blending={AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <mesh geometry={vRightGeometry} position={[0, 0, 0.13]} scale={0.98}>
        <meshBasicMaterial
          color={colors.crimson}
          transparent
          opacity={0.08}
          blending={AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <mesh geometry={slashUpGeometry} position={[0, 0, 0.13]} scale={0.98}>
        <meshBasicMaterial
          color={colors.crimson}
          transparent
          opacity={0.08}
          blending={AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <mesh geometry={slashDownGeometry} position={[0, 0, 0.13]} scale={0.98}>
        <meshBasicMaterial
          color={colors.crimson}
          transparent
          opacity={0.08}
          blending={AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      <mesh position={[0, 0, 0.18]}>
        <torusGeometry args={[1.48, 0.012, 8, 112]} />
        <meshBasicMaterial color={colors.gold} toneMapped={false} />
      </mesh>
      <pointLight
        color={colors.crimson}
        intensity={2.2}
        distance={6}
        decay={2}
        position={[0, 0, 1.3]}
      />
    </group>
  );
}

function EnergyArchitecture({
  colors,
  particleCount,
  segmentCount,
}: {
  colors: SceneColors;
  particleCount: number;
  segmentCount: number;
}) {
  const ringsRef = useRef<Group | null>(null);
  const glowRef = useRef<Points | null>(null);
  const roughness = useMemo(makeBrushedRoughnessMap, []);
  const particles = useMemo(() => makeParticlePositions(particleCount), [particleCount]);

  useEffect(() => () => roughness.dispose(), [roughness]);

  useFrame((state, delta) => {
    if (ringsRef.current) {
      ringsRef.current.rotation.z = MathUtils.damp(
        ringsRef.current.rotation.z,
        Math.sin(state.clock.elapsedTime * 0.28) * 0.09,
        1.1,
        delta,
      );
      ringsRef.current.rotation.x = MathUtils.damp(
        ringsRef.current.rotation.x,
        state.pointer.y * 0.045,
        2.2,
        delta,
      );
    }
    if (glowRef.current) glowRef.current.rotation.y += delta * 0.018;
  });

  return (
    <group>
      <points ref={glowRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[particles, 3]} />
        </bufferGeometry>
        <pointsMaterial
          color={colors.silver}
          size={0.024}
          sizeAttenuation
          transparent
          opacity={0.55}
          depthWrite={false}
        />
      </points>

      <group ref={ringsRef}>
        <mesh rotation={[Math.PI / 2.8, 0.18, 0]}>
          <torusGeometry args={[2.13, 0.025, 10, segmentCount < 80 ? 64 : 112]} />
          <meshPhysicalMaterial
            color={colors.titanium}
            metalness={0.92}
            roughness={0.24}
            roughnessMap={roughness}
            clearcoat={0.56}
          />
        </mesh>
        <mesh rotation={[Math.PI / 2.8, -0.12, 0]}>
          <torusGeometry args={[2.34, 0.008, 8, segmentCount < 80 ? 64 : 112]} />
          <meshBasicMaterial color={colors.crimson} transparent opacity={0.76} toneMapped={false} />
        </mesh>
        <mesh rotation={[Math.PI / 3.5, 0.2, 0]}>
          <torusGeometry args={[2.57, 0.011, 8, segmentCount < 80 ? 64 : 112]} />
          <meshBasicMaterial color={colors.gold} transparent opacity={0.68} toneMapped={false} />
        </mesh>
        <mesh rotation={[Math.PI / 2.2, 0.44, 0]}>
          <torusGeometry args={[3.02, 0.006, 6, segmentCount < 80 ? 56 : 104]} />
          <meshBasicMaterial color={colors.blue} transparent opacity={0.55} toneMapped={false} />
        </mesh>
      </group>

      <group position={[0, -0.08, -1.1]}>
        {[-1, 1].map((side) => (
          <group key={side} position={[side * 3.45, 0.35, 0]}>
            <mesh rotation={[0, 0, side * -0.08]}>
              <boxGeometry args={[0.06, 5.9, 0.18]} />
              <meshPhysicalMaterial
                color={colors.titanium}
                metalness={0.93}
                roughness={0.28}
                roughnessMap={roughness}
              />
            </mesh>
            <mesh position={[side * -0.12, 0, 0.1]}>
              <boxGeometry args={[0.016, 4.9, 0.02]} />
              <meshBasicMaterial
                color={colors.crimson}
                transparent
                opacity={0.8}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[side * -0.38, 0.1, -0.05]} rotation={[0, 0, side * 0.1]}>
              <boxGeometry args={[1.2, 0.66, 0.025]} />
              <meshBasicMaterial
                color={colors.blue}
                transparent
                opacity={0.12}
                wireframe
                side={DoubleSide}
              />
            </mesh>
          </group>
        ))}
      </group>

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2.25, 0]}>
        <planeGeometry args={[28, 28, 1, 1]} />
        <meshPhysicalMaterial color={colors.background} metalness={0.44} roughness={0.42} />
      </mesh>
      <gridHelper args={[28, 32, colors.titanium, colors.titanium]} position={[0, -2.22, 0]}>
        <lineBasicMaterial attach="material" color={colors.titanium} transparent opacity={0.16} />
      </gridHelper>
      <mesh position={[0, 0, -4]}>
        <coneGeometry args={[3.4, 9.5, 48, 1, true]} />
        <meshBasicMaterial
          color={colors.crimson}
          transparent
          opacity={0.035}
          side={DoubleSide}
          depthWrite={false}
          blending={AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

function CinematicWorld({
  colors,
  tier,
  onBeatChange,
  onFirstFrame,
  onQualityChange,
}: CinematicSceneProps & { colors: SceneColors }) {
  const worldRef = useRef<Group | null>(null);
  const energyRef = useRef<Group | null>(null);
  const coreRef = useRef<Group | null>(null);
  const pulseLightRef = useRef<PointLight | null>(null);
  const cameraTarget = useRef(new Vector2());
  const startedAt = useRef<number | null>(null);
  const lastBeatIndex = useRef(-1);
  const firstFrameSent = useRef(false);
  const { camera, gl } = useThree();
  const quality = graphicsTierSettings(tier);

  useFrame((state, delta) => {
    const now = performance.now();
    if (startedAt.current === null) startedAt.current = now;
    const elapsedMs = now - startedAt.current;
    const beatIndex = Math.min(BEATS.length - 1, Math.floor(elapsedMs / BEAT_DURATION_MS));
    if (beatIndex !== lastBeatIndex.current) {
      lastBeatIndex.current = beatIndex;
      onBeatChange(BEATS[beatIndex] ?? "void");
    }
    if (!firstFrameSent.current && gl.info.render.frame > 0) {
      firstFrameSent.current = true;
      onFirstFrame();
    }

    cameraTarget.current.set(state.pointer.x * 0.2, 0.18 + state.pointer.y * 0.11);
    camera.position.x = MathUtils.damp(camera.position.x, cameraTarget.current.x, 1.6, delta);
    camera.position.y = MathUtils.damp(camera.position.y, cameraTarget.current.y, 1.6, delta);
    const reveal = MathUtils.smoothstep(elapsedMs, 3_900, 12_000);
    const arrival = MathUtils.smoothstep(elapsedMs, 19_000, 23_000);
    camera.position.z = MathUtils.damp(
      camera.position.z,
      9.4 - reveal * 2.15 + arrival * 1.05,
      1.2,
      delta,
    );
    camera.lookAt(0, 0, 0);

    if (worldRef.current) {
      worldRef.current.rotation.y = MathUtils.damp(
        worldRef.current.rotation.y,
        state.pointer.x * 0.055,
        1.8,
        delta,
      );
      worldRef.current.rotation.x = MathUtils.damp(
        worldRef.current.rotation.x,
        -state.pointer.y * 0.035,
        1.8,
        delta,
      );
      const bloomIn = MathUtils.smoothstep(elapsedMs, 7_000, 12_000);
      worldRef.current.scale.setScalar(0.94 + bloomIn * 0.06);
    }
    const energyReveal = MathUtils.smoothstep(elapsedMs, 0, 8_000);
    const emblemReveal = MathUtils.smoothstep(elapsedMs, 6_200, 10_000);
    if (energyRef.current) energyRef.current.scale.setScalar(0.4 + energyReveal * 0.6);
    if (coreRef.current) coreRef.current.scale.setScalar(0.015 + emblemReveal * 0.985);
    if (pulseLightRef.current) {
      const energyPulse = 0.5 + 0.5 * Math.sin(elapsedMs / 620);
      pulseLightRef.current.intensity = 1.5 + emblemReveal * (7.5 + energyPulse * 3.5);
    }
  });

  return (
    <>
      <color attach="background" args={[colors.background]} />
      <fog attach="fog" args={[colors.background, 12, 29]} />
      <ambientLight intensity={0.45} />
      <hemisphereLight args={[colors.silver, colors.background, 0.58]} />
      <directionalLight color={colors.silver} intensity={2.1} position={[3, 6, 5]} />
      <directionalLight color={colors.gold} intensity={0.72} position={[-4, 1, 2]} />
      <pointLight
        ref={pulseLightRef}
        color={colors.crimson}
        intensity={1.5}
        distance={14}
        decay={2}
        position={[0, 1.5, -1.8]}
      />
      <Environment resolution={64} frames={1}>
        <Lightformer
          color={colors.silver}
          intensity={2.3}
          position={[0, 5, 2]}
          scale={[9, 2.2, 1]}
        />
        <Lightformer
          color={colors.gold}
          intensity={0.8}
          position={[-4, 0.4, 2]}
          rotation={[0, Math.PI / 2, 0]}
          scale={[5, 0.7, 1]}
        />
        <Lightformer
          color={colors.crimson}
          intensity={1.1}
          position={[4, 1.1, -2]}
          rotation={[0, -Math.PI / 3, 0]}
          scale={[5, 1.2, 1]}
        />
      </Environment>
      <group ref={worldRef}>
        <group ref={energyRef}>
          <EnergyArchitecture
            colors={colors}
            particleCount={quality.particles}
            segmentCount={quality.ringSegments}
          />
        </group>
        <group ref={coreRef}>
          <VXCoreEmblem colors={colors} />
        </group>
      </group>
      <FrameProbe tier={tier} onQualityChange={onQualityChange} />
    </>
  );
}

function FrameProbe({
  tier,
  onQualityChange,
}: Pick<CinematicSceneProps, "tier" | "onQualityChange">) {
  const { gl } = useThree();
  const frames = useRef<number[]>([]);
  const sampleStartedAt = useRef<number | null>(null);
  const stableFrameCount = useRef(0);

  useEffect(() => {
    frames.current = [];
    stableFrameCount.current = 0;
    sampleStartedAt.current = null;
  }, [tier]);

  useFrame((_, delta) => {
    if (delta > 0 && delta < 2) frames.current.push(delta * 1000);
    const now = performance.now();
    if (sampleStartedAt.current === null) sampleStartedAt.current = now;
    if (now - sampleStartedAt.current < 1_800 || frames.current.length === 0) return;
    const values = frames.current.splice(0);
    const averageFrameMs = values.reduce((sum, value) => sum + value, 0) / values.length;
    stableFrameCount.current = averageFrameMs <= 24 ? stableFrameCount.current + values.length : 0;
    const nextTier = adaptGraphicsTier(tier, averageFrameMs, stableFrameCount.current);
    onQualityChange(nextTier, {
      averageFrameMs,
      drawCalls: gl.info.render.calls,
      triangles: gl.info.render.triangles,
    });
    sampleStartedAt.current = now;
  });

  return null;
}

export function CinematicScene({
  tier,
  onBeatChange,
  onFirstFrame,
  onQualityChange,
}: CinematicSceneProps) {
  const colors = useSceneColors();
  const quality = graphicsTierSettings(tier);
  if (!colors) return null;
  return (
    <Canvas
      dpr={quality.dpr}
      camera={{ position: [0, 0.18, 9.4], fov: 39, near: 0.1, far: 60 }}
      gl={{
        alpha: false,
        antialias: tier === "ultra" || tier === "high",
        powerPreference: "high-performance",
        toneMapping: ACESFilmicToneMapping,
      }}
      className="absolute inset-0"
      aria-label="Interactive VICTOR-X cinematic chamber"
    >
      <CinematicWorld
        colors={colors}
        tier={tier}
        onBeatChange={onBeatChange}
        onFirstFrame={onFirstFrame}
        onQualityChange={onQualityChange}
      />
      {quality.bloom && (
        <EffectComposer multisampling={tier === "ultra" ? 4 : 0}>
          <Bloom intensity={0.58} luminanceThreshold={0.8} luminanceSmoothing={0.22} mipmapBlur />
          <Vignette eskil={false} offset={0.16} darkness={0.48} />
        </EffectComposer>
      )}
    </Canvas>
  );
}
