import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AdditiveBlending, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, Points, Vector3 } from "three";
import { resolveCssColor } from "@/lib/css-color";
import type { GraphicsTier } from "@/lib/entry/graphics-quality";
import { ARCHITECTURE, pathwayActive, type LayerView, type StageId, type StageState, type StageView } from "@/lib/observatory/architecture";

export interface ArchitectureSceneProps {
  views: Record<StageId, StageView>;
  layers: LayerView[];
  selected: StageId;
  onSelect: (id: StageId) => void;
  tier: Exclude<GraphicsTier, "fallback">;
  onFrameMs: (averageMs: number, frames: number) => void;
}

const POSITIONS = ARCHITECTURE.map((_, i) => new Vector3(Math.sin(i * 0.75) * 3.2, 0, -i * 2.4));
const PARTICLES: Record<ArchitectureSceneProps["tier"], number> = { ultra: 48, high: 36, balanced: 24, performance: 10 };
const DPR: Record<ArchitectureSceneProps["tier"], number> = { ultra: 2, high: 1.75, balanced: 1.5, performance: 1 };

interface Palette { primary: Color; bull: Color; warning: Color; bear: Color; idle: Color; titanium: Color; grid: string; gridMinor: string; background: Color }

function usePalette(): Palette {
  return useMemo(() => {
    const c = (v: string, f: string) => new Color(resolveCssColor(v, f).replace(/rgba\((\d+), (\d+), (\d+), [\d.]+\)/, "rgb($1, $2, $3)"));
    return {
      primary: c("--primary", "rgb(255,59,48)"),
      bull: c("--bull", "rgb(48,209,88)"),
      warning: c("--warning", "rgb(255,159,10)"),
      bear: c("--bear", "rgb(255,59,48)"),
      idle: c("--muted-foreground", "rgb(120,120,128)"),
      titanium: c("--muted-foreground", "rgb(142,142,147)"),
      grid: resolveCssColor("--border", "rgba(255,255,255,0.12)").replace(/, [\d.]+\)$/, ")").replace("rgba", "rgb"),
      gridMinor: resolveCssColor("--card", "rgba(20,20,24,1)").replace(/, [\d.]+\)$/, ")").replace("rgba", "rgb"),
      background: c("--background", "rgb(9,9,11)"),
    };
  }, []);
}

function stateColor(state: StageState, p: Palette): Color {
  if (state === "RUNNING") return p.primary;
  if (state === "COMPLETED") return p.bull;
  if (state === "FAILED") return p.bear;
  if (state === "SKIPPED") return p.warning;
  return p.idle;
}

function CameraRig({ selected }: { selected: StageId }) {
  const { camera } = useThree();
  const target = useRef(new Vector3());
  const look = useRef(new Vector3(0, 0, -4));
  useFrame((_, delta) => {
    const index = ARCHITECTURE.findIndex((s) => s.id === selected);
    const p = POSITIONS[Math.max(0, index)] ?? POSITIONS[0]!;
    target.current.set(p.x * 0.6, 3.2, p.z + 6.4);
    const k = 1 - Math.exp(-delta * 2.4);
    camera.position.lerp(target.current, k);
    look.current.lerp(p, k);
    camera.lookAt(look.current);
  });
  return null;
}

function Chambers({ views, selected, onSelect, palette }: Pick<ArchitectureSceneProps, "views" | "selected" | "onSelect"> & { palette: Palette }) {
  const bodies = useRef<InstancedMesh>(null);
  const rings = useRef<Array<Mesh | null>>([]);
  useEffect(() => {
    const mesh = bodies.current;
    if (!mesh) return;
    const o = new Object3D();
    POSITIONS.forEach((p, i) => {
      o.position.copy(p);
      o.position.y = 0.25;
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, []);
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    ARCHITECTURE.forEach((stage, i) => {
      const ring = rings.current[i];
      if (!ring) return;
      const material = ring.material as MeshBasicMaterial;
      const state = views[stage.id].state;
      material.color.copy(stateColor(state, palette));
      const base = state === "WAITING" || state === "UNAVAILABLE" ? 0.25 : 0.9;
      material.opacity = state === "RUNNING" ? 0.55 + Math.sin(t * 3) * 0.35 : base;
      const s = stage.id === selected ? 1.12 : 1;
      ring.scale.setScalar(s);
    });
  });
  return (
    <group>
      <instancedMesh
        ref={bodies}
        args={[undefined, undefined, POSITIONS.length]}
        onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); if (e.instanceId !== undefined) { const s = ARCHITECTURE[e.instanceId]; if (s) onSelect(s.id); } }}
        onPointerOver={() => { document.body.style.cursor = "pointer"; }}
        onPointerOut={() => { document.body.style.cursor = ""; }}
      >
        <cylinderGeometry args={[0.8, 0.9, 0.5, 6]} />
        <meshStandardMaterial color={palette.titanium} metalness={0.55} roughness={0.38} />
      </instancedMesh>
      {POSITIONS.map((p, i) => (
        <mesh key={i} ref={(m) => { rings.current[i] = m; }} position={[p.x, 0.52, p.z]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.86, 0.035, 8, 48]} />
          <meshBasicMaterial transparent blending={AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

function LayerPillars({ layers, palette }: { layers: LayerView[]; palette: Palette }) {
  const p = POSITIONS[4]!;
  return (
    <group position={[p.x, 0.5, p.z]}>
      {layers.map((layer, i) => {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        return (
          <mesh key={layer.name} position={[Math.cos(a) * 0.45, 0.3, Math.sin(a) * 0.45]}>
            <boxGeometry args={[0.16, 0.6, 0.16]} />
            <meshStandardMaterial color={palette.titanium} emissive={stateColor(layer.state, palette)} emissiveIntensity={layer.state === "COMPLETED" ? 0.9 : 0.15} metalness={0.6} roughness={0.4} />
          </mesh>
        );
      })}
    </group>
  );
}

function Pathways({ views, tier, palette }: { views: Record<StageId, StageView>; tier: ArchitectureSceneProps["tier"]; palette: Palette }) {
  const segments = useMemo(() => POSITIONS.slice(0, -1).map((a, i) => {
    const b = POSITIONS[i + 1]!;
    const mid = a.clone().lerp(b, 0.5).add(new Vector3(0, 0.25, 0));
    return new CatmullRomCurve3([a.clone().setY(0.1), mid, b.clone().setY(0.1)]);
  }), []);
  const active = ARCHITECTURE.slice(0, -1).map((s, i) => pathwayActive(views[s.id], views[ARCHITECTURE[i + 1]!.id]));
  const activeIdx = active.flatMap((on, i) => (on ? [i] : []));
  const perSeg = PARTICLES[tier];
  const points = useRef<Points>(null);
  const geometry = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(Math.max(1, activeIdx.length * perSeg) * 3), 3));
    return g;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIdx.join(","), perSeg]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const tmp = useMemo(() => new Vector3(), []);
  useFrame(({ clock }) => {
    if (!points.current || activeIdx.length === 0) return;
    const attr = geometry.getAttribute("position") as BufferAttribute;
    const t = clock.getElapsedTime() * 0.25;
    let k = 0;
    for (const seg of activeIdx) {
      const curve = segments[seg]!;
      for (let j = 0; j < perSeg; j++) {
        curve.getPointAt((t + j / perSeg) % 1, tmp);
        attr.setXYZ(k++, tmp.x, tmp.y + 0.04, tmp.z);
      }
    }
    attr.needsUpdate = true;
  });
  return (
    <group>
      {segments.map((curve, i) => (
        <mesh key={i}>
          <tubeGeometry args={[curve, 24, active[i] ? 0.035 : 0.02, 6, false]} />
          <meshBasicMaterial color={active[i] ? palette.primary : palette.idle} transparent opacity={active[i] ? 0.85 : 0.18} toneMapped={false} />
        </mesh>
      ))}
      {activeIdx.length > 0 && (
        <points ref={points} geometry={geometry}>
          <pointsMaterial size={0.09} color={palette.primary} transparent opacity={0.95} blending={AdditiveBlending} depthWrite={false} sizeAttenuation toneMapped={false} />
        </points>
      )}
    </group>
  );
}

function FrameMeter({ onFrameMs }: { onFrameMs: ArchitectureSceneProps["onFrameMs"] }) {
  const acc = useRef({ total: 0, frames: 0, stable: 0 });
  useFrame((_, delta) => {
    const a = acc.current;
    a.total += delta * 1000;
    a.frames += 1;
    if (a.frames >= 90) {
      const avg = a.total / a.frames;
      a.stable = avg <= 24 ? a.stable + a.frames : 0;
      onFrameMs(avg, a.stable);
      a.total = 0;
      a.frames = 0;
    }
  });
  return null;
}

/** Engineered titanium chambers connected by pathways that glow only when real data flows. */
export function ArchitectureScene(props: ArchitectureSceneProps) {
  const palette = usePalette();
  const selectedIndex = ARCHITECTURE.findIndex((s) => s.id === props.selected);
  const sp = POSITIONS[Math.max(0, selectedIndex)]!;
  return (
    <Canvas
      dpr={[1, DPR[props.tier]]}
      gl={{ antialias: props.tier !== "performance", powerPreference: "high-performance" }}
      camera={{ position: [0, 4, 7], fov: 45, near: 0.1, far: 80 }}
      onCreated={({ scene }) => { scene.background = palette.background; }}
    >
      <fog attach="fog" args={[palette.background, 10, 30]} />
      <ambientLight intensity={0.25} />
      <hemisphereLight args={[palette.titanium, palette.background, 0.9]} />
      <directionalLight position={[4, 8, 4]} intensity={1.1} />
      <pointLight position={[sp.x, 2.2, sp.z]} intensity={6} distance={6} color={palette.primary} />
      <gridHelper args={[60, 60, palette.gridMinor, palette.gridMinor]} position={[0, -0.001, -10]} />
      <Chambers views={props.views} selected={props.selected} onSelect={props.onSelect} palette={palette} />
      <LayerPillars layers={props.layers} palette={palette} />
      <Pathways views={props.views} tier={props.tier} palette={palette} />
      <CameraRig selected={props.selected} />
      <FrameMeter onFrameMs={props.onFrameMs} />
    </Canvas>
  );
}
