"use client";

import { PerformanceMonitor, Sky } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import {
  type FinishedLap,
  type GhostView,
  type Input,
  type Race,
  type RaceStatus,
  sampleAt,
} from "@/lib/engine";
import {
  buildTrackGeometry,
  buildTrees,
  ROAD_HALF_WIDTH,
  SCALE,
  type TrackGeometry,
} from "@/lib/geometry3d";
import type { Track } from "@/lib/tracks";

type HudRefs = {
  timer: RefObject<HTMLSpanElement | null>;
  speed: RefObject<HTMLSpanElement | null>;
  progress: RefObject<HTMLDivElement | null>;
};

type Props = {
  track: Track;
  race: Race;
  keys: RefObject<Input>;
  ghosts: GhostView[];
  hud: HudRefs;
  onStatus: (status: RaceStatus) => void;
  onLap: (lap: FinishedLap) => void;
};

/** Speed shown on the gauge, in km/h. The game's own units are px/s. */
const KMH_PER_SPEED = 0.8;
const MAX_SPEED = 260;
const SUN_DIRECTION = new THREE.Vector3(70, 60, 35);
const FOG_COLOR = "#cfe0ee";

export function Scene3D({ track, race, keys, ghosts, hud, onStatus, onLap }: Props) {
  const [dpr, setDpr] = useState(1.75);
  return (
    <Canvas
      shadows="percentage"
      dpr={Math.min(dpr, typeof window === "undefined" ? 1 : window.devicePixelRatio)}
      camera={{ fov: 58, near: 0.5, far: 1500, position: [0, 6, -10] }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
    >
      <PerformanceMonitor onDecline={() => setDpr(1)} />
      <color attach="background" args={[FOG_COLOR]} />
      <fog attach="fog" args={[FOG_COLOR, 140, 520]} />
      <Sky
        sunPosition={SUN_DIRECTION.toArray()}
        turbidity={5}
        rayleigh={1.4}
        mieCoefficient={0.004}
      />
      <Lights race={race} />
      <Grass />
      <Course track={track} />
      <Trees track={track} />
      <PlayerCar race={race} keys={keys} />
      {ghosts.map((g) => (
        <GhostCar key={g.name} ghost={g} race={race} />
      ))}
      <ChaseCamera race={race} />
      <Driver race={race} keys={keys} hud={hud} onStatus={onStatus} onLap={onLap} />
    </Canvas>
  );
}

/** Advances the race once per frame, before anything reads the car's pose. */
function Driver({
  race,
  keys,
  hud,
  onStatus,
  onLap,
}: Pick<Props, "race" | "keys" | "hud" | "onStatus" | "onLap">) {
  const shown = useRef<RaceStatus>("ready");
  const finishedAt = useRef(0);
  const lastKmh = useRef(-1);
  const lastTimerMs = useRef(-1);

  useFrame((state, delta) => {
    const dt = Math.min(0.05, delta);
    const now = state.clock.elapsedTime * 1000;
    const input = keys.current;

    if (race.status === "finished" && input.throttle && now - finishedAt.current > 800) {
      race.reset();
    }
    race.update(dt, input);

    if (race.status !== shown.current) {
      shown.current = race.status;
      onStatus(race.status);
      if (race.status === "finished") {
        finishedAt.current = now;
        const lap = race.takeFinishedLap();
        if (lap) {
          if (hud.timer.current) hud.timer.current.textContent = formatTimer(lap.lapMs);
          onLap(lap);
        }
      }
    }

    // The HUD is updated in place: no React render per frame.
    if (hud.timer.current && race.status !== "finished") {
      const ms = Math.floor(race.elapsedMs);
      if (ms !== lastTimerMs.current) {
        lastTimerMs.current = ms;
        hud.timer.current.textContent = formatTimer(race.elapsedMs);
      }
    }
    const kmh = Math.round(Math.abs(race.speed) * KMH_PER_SPEED);
    if (hud.speed.current && kmh !== lastKmh.current) {
      lastKmh.current = kmh;
      hud.speed.current.textContent = String(kmh);
    }
    if (hud.progress.current) {
      const p = race.status === "finished" ? 1 : race.lapProgress;
      hud.progress.current.style.transform = `scaleX(${p})`;
    }
  }, -1);

  return null;
}

function formatTimer(ms: number) {
  const total = Math.max(0, Math.round(ms));
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(total % 1000).padStart(3, "0")}`;
}

function Lights({ race }: { race: Race }) {
  const light = useRef<THREE.DirectionalLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  const offset = useMemo(() => SUN_DIRECTION.clone().normalize().multiplyScalar(110), []);

  useEffect(() => {
    if (light.current) light.current.target = target;
  }, [target]);

  // The shadow camera is small and follows the car, so shadows stay sharp and cheap.
  useFrame(() => {
    const l = light.current;
    if (!l) return;
    const x = race.x * SCALE;
    const z = race.y * SCALE;
    l.position.set(x + offset.x, offset.y, z + offset.z);
    target.position.set(x, 0, z);
    target.updateMatrixWorld();
  });

  return (
    <>
      <hemisphereLight args={["#cfe6ff", "#4a6a38", 0.9]} />
      <directionalLight
        ref={light}
        color="#fff2dc"
        intensity={2.2}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-34}
        shadow-camera-right={34}
        shadow-camera-top={34}
        shadow-camera-bottom={-34}
        shadow-camera-near={10}
        shadow-camera-far={260}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
      />
      <primitive object={target} />
    </>
  );
}

function Grass() {
  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(1200, 1200, 120, 120);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const base = new THREE.Color("#5f9a47");
    const dark = new THREE.Color("#4d8639");
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const n = Math.sin(x * 0.045) * Math.cos(z * 0.038) + Math.sin(x * 0.13 + z * 0.09) * 0.5;
      c.copy(base).lerp(dark, Math.min(1, Math.max(0, n * 0.5 + 0.5)));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return geo;
  }, []);
  return (
    <mesh geometry={geometry} receiveShadow position={[85, 0, 50]}>
      <meshStandardMaterial vertexColors roughness={1} />
    </mesh>
  );
}

function startLineTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 192;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const cell = 32;
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 2; col++) {
        ctx.fillStyle = (row + col) % 2 === 0 ? "#f4f6f9" : "#16191d";
        ctx.fillRect(col * cell, row * cell, cell, cell);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function Course({ track }: { track: Track }) {
  const geo: TrackGeometry = useMemo(() => buildTrackGeometry(track), [track]);
  const checker = useMemo(startLineTexture, []);
  const w = ROAD_HALF_WIDTH;
  // Posts stand well outside the curbs and the beam is high, so the gate never blocks the chase view.
  const postX = w + 4.2;
  return (
    <group>
      <mesh geometry={geo.road} receiveShadow>
        <meshStandardMaterial
          color="#3a3f48"
          roughness={0.95}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>
      <mesh geometry={geo.dashes}>
        <meshStandardMaterial
          color="#d9dde3"
          roughness={0.9}
          polygonOffset
          polygonOffsetFactor={-3}
          polygonOffsetUnits={-3}
        />
      </mesh>
      {[geo.curbLeft, geo.curbRight].map((g, i) => (
        <mesh key={i === 0 ? "l" : "r"} geometry={g} receiveShadow>
          <meshStandardMaterial
            vertexColors
            roughness={0.8}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        </mesh>
      ))}

      {/* Start/finish line, local +X is the direction of travel. */}
      <group position={[geo.start.x, 0, geo.start.z]} rotation={[0, geo.start.rotationY, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, Math.PI / 2]} position={[0, 0.1, 0]} receiveShadow>
          <planeGeometry args={[w * 2, 2.4]} />
          <meshStandardMaterial
            map={checker}
            roughness={0.9}
            polygonOffset
            polygonOffsetFactor={-4}
            polygonOffsetUnits={-4}
          />
        </mesh>
        {[-postX, postX].map((z) => (
          <mesh key={z} position={[0, 6, z]} castShadow>
            <boxGeometry args={[0.5, 12, 0.5]} />
            <meshStandardMaterial color="#d9dde3" roughness={0.6} />
          </mesh>
        ))}
        <mesh position={[0, 12.2, 0]} castShadow>
          <boxGeometry args={[1, 0.9, postX * 2 + 0.5]} />
          <meshStandardMaterial color="#1b1f25" roughness={0.6} />
        </mesh>
        <mesh position={[0.55, 12.2, 0]}>
          <boxGeometry args={[0.1, 0.35, postX * 2 - 1]} />
          <meshStandardMaterial color="#3ecfb8" emissive="#3ecfb8" emissiveIntensity={0.6} />
        </mesh>
      </group>
    </group>
  );
}

function Trees({ track }: { track: Track }) {
  const specs = useMemo(() => buildTrees(track, 650), [track]);
  const trunks = useRef<THREE.InstancedMesh>(null);
  const crowns = useRef<THREE.InstancedMesh>(null);
  const tops = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const color = new THREE.Color();
    const low = new THREE.Color("#2f6b3a");
    const high = new THREE.Color("#4a8a3f");
    for (const [i, t] of specs.entries()) {
      const s = t.scale;
      q.setFromEuler(new THREE.Euler(0, t.tone * 6, 0));
      m.compose(new THREE.Vector3(t.x, 0.9 * s, t.z), q, new THREE.Vector3(s, s, s));
      trunks.current?.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(t.x, 3.1 * s, t.z), q, new THREE.Vector3(s, s, s));
      crowns.current?.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(t.x, 4.7 * s, t.z), q, new THREE.Vector3(s, s, s));
      tops.current?.setMatrixAt(i, m);
      color.copy(low).lerp(high, t.tone);
      crowns.current?.setColorAt(i, color);
      tops.current?.setColorAt(i, color);
    }
    for (const mesh of [trunks.current, crowns.current, tops.current]) {
      if (!mesh) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }, [specs]);

  return (
    <group>
      <instancedMesh ref={trunks} args={[undefined, undefined, specs.length]} castShadow>
        <cylinderGeometry args={[0.28, 0.4, 1.8, 6]} />
        <meshStandardMaterial color="#5a3d2b" roughness={1} />
      </instancedMesh>
      <instancedMesh ref={crowns} args={[undefined, undefined, specs.length]} castShadow>
        <coneGeometry args={[1.9, 3.2, 7]} />
        <meshStandardMaterial roughness={0.95} flatShading />
      </instancedMesh>
      <instancedMesh ref={tops} args={[undefined, undefined, specs.length]} castShadow>
        <coneGeometry args={[1.35, 2.5, 7]} />
        <meshStandardMaterial roughness={0.95} flatShading />
      </instancedMesh>
    </group>
  );
}

type CarParts = {
  frontPivots: (THREE.Group | null)[];
  spinners: (THREE.Group | null)[];
  tailLight: THREE.MeshStandardMaterial | null;
};

function emptyParts(): CarParts {
  return { frontPivots: [], spinners: [], tailLight: null };
}

/** Low-poly car from boxes and cylinders. Local +X is forward, +Y is up. */
function CarModel({
  body,
  ghost = false,
  parts,
}: {
  body: string;
  ghost?: boolean;
  parts?: RefObject<CarParts>;
}) {
  const cast = !ghost;
  const opacity = ghost ? 0.5 : 1;
  const transparent = ghost;
  const mat = (color: string, extra?: Partial<THREE.MeshStandardMaterialParameters>) => (
    <meshStandardMaterial
      color={color}
      roughness={0.55}
      metalness={0.1}
      transparent={transparent}
      opacity={opacity}
      depthWrite={!ghost}
      {...extra}
    />
  );
  const wheelXZ: [number, number, boolean][] = [
    [1.45, 1.08, true],
    [1.45, -1.08, true],
    [-1.4, 1.1, false],
    [-1.4, -1.1, false],
  ];

  return (
    <group>
      <mesh position={[0, 0.62, 0]} castShadow={cast}>
        <boxGeometry args={[4.4, 0.62, 2.1]} />
        {mat(body)}
      </mesh>
      <mesh position={[1.55, 0.98, 0]} castShadow={cast}>
        <boxGeometry args={[1.3, 0.2, 1.9]} />
        {mat(body)}
      </mesh>
      <mesh position={[-0.35, 1.25, 0]} castShadow={cast}>
        <boxGeometry args={[2.0, 0.62, 1.7]} />
        {mat("#161b20", { roughness: 0.25, metalness: 0.3 })}
      </mesh>
      <mesh position={[-0.35, 1.6, 0]} castShadow={cast}>
        <boxGeometry args={[1.7, 0.1, 1.5]} />
        {mat(body)}
      </mesh>

      {/* Spoiler */}
      {[-0.75, 0.75].map((z) => (
        <mesh key={z} position={[-2.0, 1.12, z]} castShadow={cast}>
          <boxGeometry args={[0.2, 0.5, 0.12]} />
          {mat("#1b1f25")}
        </mesh>
      ))}
      <mesh position={[-2.05, 1.42, 0]} castShadow={cast}>
        <boxGeometry args={[0.75, 0.1, 2.3]} />
        {mat("#1b1f25")}
      </mesh>

      {/* Lights */}
      {[-0.7, 0.7].map((z) => (
        <mesh key={z} position={[2.2, 0.7, z]}>
          <boxGeometry args={[0.1, 0.22, 0.4]} />
          <meshStandardMaterial
            color="#fff6cf"
            emissive="#fff0b0"
            emissiveIntensity={ghost ? 0 : 1.2}
            transparent={transparent}
            opacity={opacity}
          />
        </mesh>
      ))}
      {[-0.7, 0.7].map((z) => (
        <mesh key={z} position={[-2.2, 0.75, z]}>
          <boxGeometry args={[0.1, 0.2, 0.5]} />
          <meshStandardMaterial
            ref={(m) => {
              if (m && parts && z === 0.7) parts.current.tailLight = m;
            }}
            color="#7a1f1a"
            emissive="#ff3b2e"
            emissiveIntensity={0.3}
            transparent={transparent}
            opacity={opacity}
          />
        </mesh>
      ))}

      {/* Wheels: the front pair steers, every wheel spins. */}
      {wheelXZ.map(([x, z, front], i) => (
        <group
          key={`${x}:${z}`}
          position={[x, 0.45, z]}
          ref={(g) => {
            if (parts && front) parts.current.frontPivots[i] = g;
          }}
        >
          <group
            ref={(g) => {
              if (parts) parts.current.spinners[i] = g;
            }}
          >
            <mesh rotation={[Math.PI / 2, 0, 0]} castShadow={cast}>
              <cylinderGeometry args={[0.46, 0.46, 0.4, 10]} />
              {mat("#14171b", { roughness: 0.9, metalness: 0 })}
            </mesh>
            <mesh position={[0, 0, z > 0 ? 0.21 : -0.21]}>
              <boxGeometry args={[0.55, 0.14, 0.04]} />
              {mat("#b4bac4", { roughness: 0.4, metalness: 0.5 })}
            </mesh>
          </group>
        </group>
      ))}
    </group>
  );
}

function PlayerCar({ race, keys }: { race: Race; keys: RefObject<Input> }) {
  const group = useRef<THREE.Group>(null);
  const parts = useRef<CarParts>(emptyParts());
  const steer = useRef(0);
  const roll = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(0.05, delta);
    const g = group.current;
    if (!g) return;
    g.position.set(race.x * SCALE, 0, race.y * SCALE);
    g.rotation.y = -race.angle;

    const input = keys.current;
    const target = ((input.left ? 1 : 0) - (input.right ? 1 : 0)) * 0.45;
    steer.current += (target - steer.current) * (1 - Math.exp(-dt * 14));
    // A little body roll into the corner, scaled by speed.
    const rollTarget = -steer.current * Math.min(1, Math.abs(race.speed) / MAX_SPEED) * 0.12;
    roll.current += (rollTarget - roll.current) * (1 - Math.exp(-dt * 8));
    g.rotation.x = roll.current;

    for (const pivot of parts.current.frontPivots) if (pivot) pivot.rotation.y = steer.current;
    const spin = (race.speed * SCALE * dt) / 0.46;
    for (const s of parts.current.spinners) if (s) s.rotation.z -= spin;

    const tail = parts.current.tailLight;
    if (tail) tail.emissiveIntensity = input.brake && race.speed > 5 ? 2.4 : 0.3;
  });

  return (
    <group ref={group}>
      <CarModel body="#3ecfb8" parts={parts} />
    </group>
  );
}

function GhostCar({ ghost, race }: { ghost: GhostView; race: Race }) {
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    // Before the start every ghost would sit inside the player's car, so hide them.
    g.visible = race.status !== "ready";
    if (!g.visible) return;
    const s = sampleAt(ghost.path, race.elapsedMs);
    if (!s) return;
    g.position.set(s.x * SCALE, 0, s.y * SCALE);
    g.rotation.y = -s.angle;
  });
  return (
    <group ref={group}>
      <CarModel body="#9b8afb" ghost />
      <NameTag name={ghost.name} />
    </group>
  );
}

/** A name label that always faces the camera, drawn into a texture. */
function NameTag({ name }: { name: string }) {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#12151a";
      ctx.beginPath();
      ctx.roundRect(2, 2, 252, 60, 12);
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#9b8afb";
      ctx.stroke();
      ctx.fillStyle = "#e8eaed";
      ctx.font = "600 30px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(name, 128, 33, 232);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [name]);

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <sprite position={[0, 3.2, 0]} scale={[0.17, 0.0425, 1]} renderOrder={10}>
      <spriteMaterial
        map={texture}
        sizeAttenuation={false}
        depthTest={false}
        transparent
        toneMapped={false}
      />
    </sprite>
  );
}

/** Follows behind the car. The camera heading is smoothed so it does not whip around in a corner. */
function ChaseCamera({ race }: { race: Race }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const heading = useRef(race.angle);
  const look = useRef(new THREE.Vector3());
  const wanted = useRef(new THREE.Vector3());
  const placed = useRef(false);

  useFrame((_, delta) => {
    const dt = Math.min(0.05, delta);
    const speedRatio = Math.min(1, Math.abs(race.speed) / MAX_SPEED);

    let diff = race.angle - heading.current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    heading.current += diff * (1 - Math.exp(-dt * 3.2));

    const cx = race.x * SCALE;
    const cz = race.y * SCALE;
    const back = 9.5 + speedRatio * 3.5;
    const height = 4.3 + speedRatio * 1.3;
    wanted.current.set(
      cx - Math.cos(heading.current) * back,
      height,
      cz - Math.sin(heading.current) * back,
    );

    if (!placed.current || camera.position.distanceTo(wanted.current) > 40) {
      camera.position.copy(wanted.current);
      placed.current = true;
    } else {
      camera.position.lerp(wanted.current, 1 - Math.exp(-dt * 7));
    }

    const ahead = 6 + speedRatio * 5;
    look.current.set(cx + Math.cos(race.angle) * ahead, 1.1, cz + Math.sin(race.angle) * ahead);
    camera.lookAt(look.current);

    const fov = 58 + speedRatio * 16;
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 4));
      camera.updateProjectionMatrix();
    }
  });
  return null;
}
