'use client';
// The cutaway workshop: five rooms in a row, one per step of a run, seen like a dollhouse with the
// front wall and roof removed. Page scroll (progress ref, in "stops") drives the camera from room to room.
import { useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { PerformanceMonitor, RoundedBox } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import * as THREE from 'three';
import type { WorkshopData, WorkshopAttack } from './data';

// Matches the site's palette (globals.css): white canvas, ink, and status colours with one meaning each:
// red = got in, green = fixed, amber = needs you.
export const C = {
  frost: '#0b0d10', // --bg: the night sky behind the workshop, and its fog
  snow: '#ffffff',
  plaster: '#fbfbfc',
  cut: '#15171c', // --ink: the dark "cut" line dollhouse renders show
  spruce: '#15171c',
  pine: '#1a7f37', // --green: fixed / pass
  lantern: '#e0a33c', // warm lamp light; the status light uses it when a fix needs the owner
  alarm: '#b3261e', // --red: got in
  wood: '#b9a58f',
  woodDark: '#8a7660',
  steel: '#8b919b', // --grey
  glass: '#d6e4f0',
};

const ROOM = 4.4; // room pitch along x
const H = 2.6; // wall height
const D = 4.2; // room depth
const cx = (i: number) => i * ROOM;

// Camera stops: overview, five rooms, overview after the fixes.
type Stop = { pos: [number, number, number]; look: [number, number, number] };
const MID = cx(2);
// Look points sit left of each subject so it lands right of the caption card.
export const STOPS: Stop[] = [
  { pos: [MID + 3, 21, 37], look: [MID - 6.5, -0.5, -0.5] },
  ...[0, 1, 2, 3, 4].map((i): Stop => ({ pos: [cx(i) + 3.2, 6.2, 9.4], look: [cx(i) - 1.7, 0.6, -0.6] })),
  { pos: [MID + 3, 20, 35], look: [MID - 6, -0.5, 0] },
];

const smooth = (t: number) => t * t * (3 - 2 * t);
const v = new THREE.Vector3();
const l = new THREE.Vector3();
const w = new THREE.Vector3();

function Rig({ progress, reduced }: { progress: MutableRefObject<number>; reduced: boolean }) {
  const look = useRef(new THREE.Vector3(...STOPS[0].look));
  useFrame(({ camera, pointer }, delta) => {
    const p = Math.min(Math.max(progress.current, 0), STOPS.length - 1);
    const i = Math.min(Math.floor(p), STOPS.length - 2);
    const t = smooth(p - i);
    const a = STOPS[i];
    const b = STOPS[i + 1];
    v.set(...a.pos).lerp(l.set(...b.pos), t);
    // A little parallax from the pointer makes the diorama feel like an object you could pick up.
    if (!reduced) v.add(l.set(pointer.x * 0.6, pointer.y * 0.3, 0));
    const target = l.set(...a.look).lerp(w.set(...b.look), t);
    const k = reduced ? 1 : 1 - Math.exp(-delta * 4);
    camera.position.lerp(v, k);
    look.current.lerp(target, k);
    camera.lookAt(look.current);
  });
  return null;
}

// ---------- building shell ----------
function Wall({ position, size }: { position: [number, number, number]; size: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={size} />
        <meshStandardMaterial color={C.plaster} roughness={0.95} />
      </mesh>
      {/* the cut: a dark cap on top of every wall, as in architectural section drawings */}
      <mesh position={[0, size[1] / 2 + 0.01, 0]}>
        <boxGeometry args={[size[0] + 0.001, 0.02, size[2] + 0.001]} />
        <meshBasicMaterial color={C.cut} />
      </mesh>
    </group>
  );
}

function Window({ x }: { x: number }) {
  return (
    <group position={[x, 1.55, -D / 2 + 0.02]}>
      <mesh>
        <boxGeometry args={[1.3, 0.9, 0.06]} />
        <meshStandardMaterial color={C.woodDark} />
      </mesh>
      <mesh position={[0, 0, 0.035]}>
        <planeGeometry args={[1.14, 0.74]} />
        <meshStandardMaterial color="#9fb7c9" emissive="#5c7d99" emissiveIntensity={0.35} />
      </mesh>
      <mesh position={[0, 0, 0.04]}>
        <boxGeometry args={[0.04, 0.74, 0.02]} />
        <meshStandardMaterial color={C.woodDark} />
      </mesh>
    </group>
  );
}

const FLOORS = [C.wood, '#cfd8dc', C.wood, '#d9d2c3', '#b9c0c4'];

function Shell() {
  const total = ROOM * 5;
  return (
    <group>
      {/* plinth */}
      <mesh position={[MID, -0.25, 0]} receiveShadow castShadow>
        <boxGeometry args={[total + 0.5, 0.5, D + 0.5]} />
        <meshStandardMaterial color={C.spruce} roughness={0.8} />
      </mesh>
      {FLOORS.map((c, i) => (
        <mesh key={i} position={[cx(i), 0.01, 0]} rotation-x={-Math.PI / 2} receiveShadow>
          <planeGeometry args={[ROOM - 0.12, D]} />
          <meshStandardMaterial color={c} roughness={0.85} />
        </mesh>
      ))}
      {/* plank lines on the wooden floors */}
      {[0, 2].map((i) =>
        Array.from({ length: 9 }, (_, k) => (
          <mesh key={`${i}-${k}`} position={[cx(i), 0.015, -D / 2 + 0.45 * (k + 1)]} rotation-x={-Math.PI / 2}>
            <planeGeometry args={[ROOM - 0.12, 0.012]} />
            <meshBasicMaterial color={C.woodDark} transparent opacity={0.35} />
          </mesh>
        )),
      )}
      <Wall position={[MID, H / 2, -D / 2 - 0.06]} size={[total, H, 0.12]} />
      {[0, 1, 2, 3, 4].map((i) => (
        <Wall key={i} position={[cx(i) - ROOM / 2, H / 2, 0]} size={[0.12, H, D]} />
      ))}
      {[0, 1, 2, 3].map((i) => (
        <Window key={i} x={cx(i) + 0.6} />
      ))}
      {[0, 1, 2, 3, 4].map((i) => (
        <pointLight key={i} position={[cx(i), 2.3, 0.2]} color="#ffd59a" intensity={5} distance={6} decay={2} />
      ))}
    </group>
  );
}

// ---------- room 1: mailroom, the deploy arrives ----------
function Parcel({ reduced }: { reduced: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const t = reduced ? 0.5 : (clock.elapsedTime * 0.18) % 1;
    ref.current.position.x = -1.5 + t * 3;
  });
  return (
    <group ref={ref} position={[0, 0.78, 0.9]}>
      <mesh castShadow>
        <boxGeometry args={[0.42, 0.32, 0.36]} />
        <meshStandardMaterial color="#c9a274" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0, 0]}>
        <boxGeometry args={[0.43, 0.33, 0.06]} />
        <meshStandardMaterial color={C.alarm} />
      </mesh>
    </group>
  );
}

function Mailroom({ cards, reduced }: { cards: number; reduced: boolean }) {
  return (
    <group position={[cx(0), 0, 0]}>
      {/* conveyor */}
      <mesh position={[0, 0.5, 0.9]} castShadow receiveShadow>
        <boxGeometry args={[3.4, 0.14, 0.7]} />
        <meshStandardMaterial color={C.steel} metalness={0.4} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.58, 0.9]}>
        <boxGeometry args={[3.3, 0.03, 0.6]} />
        <meshStandardMaterial color="#2b3236" roughness={0.9} />
      </mesh>
      {[-1.5, 1.5].map((x) => (
        <mesh key={x} position={[x, 0.22, 0.9]} castShadow>
          <boxGeometry args={[0.1, 0.44, 0.6]} />
          <meshStandardMaterial color={C.steel} />
        </mesh>
      ))}
      <Parcel reduced={reduced} />
      {/* the Board: one card per task this run created */}
      <group position={[-0.9, 1.55, -D / 2 + 0.03]}>
        <mesh>
          <boxGeometry args={[1.6, 1.1, 0.05]} />
          <meshStandardMaterial color="#b98c5a" roughness={1} />
        </mesh>
        {Array.from({ length: Math.min(cards, 8) }, (_, k) => (
          <mesh key={k} position={[-0.55 + (k % 4) * 0.37, 0.25 - Math.floor(k / 4) * 0.45, 0.03]} rotation-z={((k * 37) % 7 - 3) * 0.02}>
            <planeGeometry args={[0.28, 0.34]} />
            <meshStandardMaterial color={k === 0 ? C.lantern : C.snow} />
          </mesh>
        ))}
      </group>
      {/* pigeonholes */}
      <group position={[1.2, 1.0, -D / 2 + 0.25]}>
        {Array.from({ length: 12 }, (_, k) => (
          <mesh key={k} position={[-0.45 + (k % 4) * 0.3, (Math.floor(k / 4) - 1) * 0.3, 0]} castShadow>
            <boxGeometry args={[0.28, 0.28, 0.36]} />
            <meshStandardMaterial color={k % 5 === 2 ? C.lantern : C.wood} roughness={0.9} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

// ---------- room 2: the sandbox, attacked ----------
function Beam({ from, to, attack, progress, reduced }: {
  from: THREE.Vector3; to: THREE.Vector3; attack: WorkshopAttack; progress: MutableRefObject<number>; reduced: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const len = from.distanceTo(to);
  useLayoutEffect(() => {
    group.current?.position.copy(from);
    group.current?.lookAt(to);
  }, [from, to]);
  const blockedAfter = attack.after === false || attack.state === 'fixed';
  const red = new THREE.Color(C.alarm);
  const green = new THREE.Color(C.pine);
  useFrame(({ clock }) => {
    if (!mat.current) return;
    // After the re-attack stop, fixed holes show as blocked (green, short beam that stops at the glass).
    const after = progress.current > 4.5 && blockedAfter;
    mat.current.color.copy(after ? green : red);
    mat.current.emissive.copy(after ? green : red);
    mat.current.opacity = after ? 0.75 : reduced ? 0.85 : 0.55 + 0.35 * Math.sin(clock.elapsedTime * 5 + from.x * 3);
    if (group.current) group.current.children[0].scale.z = after ? 0.55 : 1;
  });
  return (
    <group ref={group}>
      <mesh position={[0, 0, len / 2]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.025, 0.025, len, 8]} />
        <meshStandardMaterial ref={mat} transparent emissiveIntensity={1.2} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Turret({ at, label }: { at: THREE.Vector3; label: boolean }) {
  return (
    <group position={[at.x, 0, at.z]}>
      <mesh position={[0, 0.3, 0]} castShadow>
        <cylinderGeometry args={[0.16, 0.22, 0.6, 16]} />
        <meshStandardMaterial color={C.spruce} />
      </mesh>
      <mesh position={[0, at.y, 0]} castShadow>
        <sphereGeometry args={[0.14, 16, 12]} />
        <meshStandardMaterial color={label ? C.alarm : C.steel} emissive={label ? C.alarm : '#000'} emissiveIntensity={0.6} />
      </mesh>
    </group>
  );
}

function Sandbox({ attacks, progress, reduced }: { attacks: WorkshopAttack[]; progress: MutableRefObject<number>; reduced: boolean }) {
  const center = useMemo(() => new THREE.Vector3(cx(1), 0.75, -0.5), []);
  const shown = attacks.slice(0, 4);
  const spots = useMemo(
    () =>
      shown.map((_, k) => {
        const a = Math.PI * (0.15 + (0.7 * (k + 0.5)) / Math.max(shown.length, 1));
        return new THREE.Vector3(cx(1) + Math.cos(a) * 1.55, 0.75, -0.5 + Math.sin(a) * 1.55);
      }),
    [shown.length],
  );
  return (
    <group>
      {/* glass chamber with the app inside */}
      <mesh position={[center.x, 0.75, center.z]}>
        <boxGeometry args={[1.5, 1.5, 1.5]} />
        <meshPhysicalMaterial color={C.glass} transparent opacity={0.22} roughness={0.05} depthWrite={false} />
      </mesh>
      <mesh position={[center.x, 1.505, center.z]}>
        <boxGeometry args={[1.54, 0.04, 1.54]} />
        <meshStandardMaterial color={C.spruce} />
      </mesh>
      <mesh position={[center.x, 0.02, center.z]}>
        <boxGeometry args={[1.54, 0.04, 1.54]} />
        <meshStandardMaterial color={C.spruce} />
      </mesh>
      {/* elf-orders, as a little shop */}
      <group position={[center.x, 0.04, center.z]}>
        <mesh position={[0, 0.28, 0]} castShadow>
          <boxGeometry args={[0.6, 0.56, 0.5]} />
          <meshStandardMaterial color="#e9dcc6" />
        </mesh>
        <mesh position={[0, 0.72, 0]} rotation-y={Math.PI / 4} castShadow>
          <coneGeometry args={[0.5, 0.36, 4]} />
          <meshStandardMaterial color={C.alarm} />
        </mesh>
        <mesh position={[0, 0.18, 0.252]}>
          <planeGeometry args={[0.16, 0.3]} />
          <meshStandardMaterial color={C.woodDark} />
        </mesh>
      </group>
      {shown.map((a, k) => (
        <group key={a.id}>
          <Turret at={spots[k]} label={a.before} />
          {a.before ? <Beam from={spots[k]} to={center} attack={a} progress={progress} reduced={reduced} /> : null}
        </group>
      ))}
    </group>
  );
}

// ---------- droids ----------
function Droid({ position, body, eye, visor, reduced, phase = 0 }: {
  position: [number, number, number]; body: string; eye: string; visor?: boolean; reduced: boolean; phase?: number;
}) {
  const head = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!head.current || reduced) return;
    const t = clock.elapsedTime + phase;
    head.current.rotation.y = Math.sin(t * 0.8) * 0.35;
    head.current.position.y = 0.98 + Math.sin(t * 2) * 0.015;
  });
  return (
    <group position={position}>
      <RoundedBox args={[0.5, 0.62, 0.4]} radius={0.12} position={[0, 0.5, 0]} castShadow>
        <meshStandardMaterial color={body} roughness={0.5} />
      </RoundedBox>
      {[-0.13, 0.13].map((x) => (
        <mesh key={x} position={[x, 0.1, 0]} castShadow>
          <cylinderGeometry args={[0.07, 0.08, 0.2, 12]} />
          <meshStandardMaterial color={C.spruce} />
        </mesh>
      ))}
      <group ref={head} position={[0, 0.98, 0]}>
        <mesh castShadow>
          <sphereGeometry args={[0.22, 24, 16]} />
          <meshStandardMaterial color={body} roughness={0.45} />
        </mesh>
        {visor ? (
          <mesh position={[0, 0.02, 0.17]}>
            <boxGeometry args={[0.3, 0.08, 0.1]} />
            <meshStandardMaterial color={eye} emissive={eye} emissiveIntensity={1.4} toneMapped={false} />
          </mesh>
        ) : (
          <mesh position={[0, 0.02, 0.2]}>
            <sphereGeometry args={[0.06, 16, 12]} />
            <meshStandardMaterial color={eye} emissive={eye} emissiveIntensity={1.6} toneMapped={false} />
          </mesh>
        )}
        <mesh position={[0, 0.3, 0]}>
          <cylinderGeometry args={[0.012, 0.012, 0.18, 6]} />
          <meshStandardMaterial color={C.spruce} />
        </mesh>
        <mesh position={[0, 0.4, 0]}>
          <sphereGeometry args={[0.035, 12, 8]} />
          <meshStandardMaterial color={eye} emissive={eye} emissiveIntensity={1.4} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

function Table({ w = 1.8, d = 0.8, h = 0.78 }: { w?: number; d?: number; h?: number }) {
  return (
    <group>
      <mesh position={[0, h, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, 0.06, d]} />
        <meshStandardMaterial color={C.wood} roughness={0.8} />
      </mesh>
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => (
        <mesh key={`${sx}${sz}`} position={[(sx * (w - 0.1)) / 2, h / 2, (sz * (d - 0.1)) / 2]} castShadow>
          <boxGeometry args={[0.06, h, 0.06]} />
          <meshStandardMaterial color={C.woodDark} />
        </mesh>
      ))}
    </group>
  );
}

// ---------- room 3: the fixer Droid's workbench ----------
function Workbench({ reduced }: { reduced: boolean }) {
  return (
    <group position={[cx(2), 0, -0.9]}>
      <Table />
      {/* monitor showing a diff: red lines out, green lines in */}
      <group position={[-0.3, 1.18, -0.15]}>
        <mesh castShadow>
          <boxGeometry args={[0.8, 0.52, 0.05]} />
          <meshStandardMaterial color={C.spruce} />
        </mesh>
        {[C.alarm, C.alarm, C.pine, C.pine, C.pine].map((c, k) => (
          <mesh key={k} position={[-0.08 + (k % 2) * 0.05, 0.16 - k * 0.075, 0.03]}>
            <planeGeometry args={[0.5 - (k % 3) * 0.08, 0.035]} />
            <meshStandardMaterial color={c} emissive={c} emissiveIntensity={0.9} toneMapped={false} />
          </mesh>
        ))}
        <mesh position={[0, -0.33, 0]}>
          <boxGeometry args={[0.06, 0.16, 0.06]} />
          <meshStandardMaterial color={C.spruce} />
        </mesh>
      </group>
      {/* lamp */}
      <group position={[0.65, 0.81, 0.05]}>
        <mesh><cylinderGeometry args={[0.1, 0.12, 0.03, 16]} /><meshStandardMaterial color={C.spruce} /></mesh>
        <mesh position={[0, 0.22, 0]} rotation-z={0.3}><cylinderGeometry args={[0.012, 0.012, 0.45, 6]} /><meshStandardMaterial color={C.spruce} /></mesh>
        <mesh position={[-0.12, 0.44, 0]} rotation-z={-0.6}>
          <coneGeometry args={[0.1, 0.14, 16, 1, true]} />
          <meshStandardMaterial color={C.lantern} side={THREE.DoubleSide} />
        </mesh>
        <pointLight position={[-0.16, 0.36, 0]} color={C.lantern} intensity={2.2} distance={2.2} decay={2} />
      </group>
      {/* wrench and a patch "part" on the bench */}
      <mesh position={[0.25, 0.82, 0.2]} rotation={[0, 0.5, 0]}><boxGeometry args={[0.36, 0.025, 0.05]} /><meshStandardMaterial color={C.steel} metalness={0.6} roughness={0.3} /></mesh>
      <mesh position={[0.3, 0.84, -0.12]}><boxGeometry args={[0.14, 0.06, 0.14]} /><meshStandardMaterial color={C.pine} /></mesh>
      <Droid position={[0, 0, 0.85]} body="#e8ecef" eye={C.lantern} reduced={reduced} />
      {/* pegboard of tools */}
      <group position={[0.9, 1.6, -D / 2 + 0.95]}>
        <mesh><boxGeometry args={[1.2, 0.7, 0.03]} /><meshStandardMaterial color="#d8c9b0" /></mesh>
        {[-0.4, -0.15, 0.1, 0.35].map((x, k) => (
          <mesh key={x} position={[x, -0.02, 0.03]} rotation-z={k % 2 ? 0.2 : -0.1}>
            <boxGeometry args={[0.05, 0.42, 0.02]} />
            <meshStandardMaterial color={k === 1 ? C.alarm : C.steel} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

// ---------- room 4: the read-only reviewer ----------
function Inspection({ allPass, reduced }: { allPass: boolean; reduced: boolean }) {
  const glass = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (glass.current && !reduced) glass.current.rotation.z = Math.sin(clock.elapsedTime * 0.7) * 0.15;
  });
  const status = allPass ? C.pine : C.lantern;
  return (
    <group position={[cx(3), 0, -0.6]}>
      <group position={[-0.3, 0, -0.3]}>
        <Table w={1.4} d={0.9} />
      </group>
      {/* the diff on a clipboard */}
      <group position={[-0.5, 0.83, -0.3]} rotation-x={-Math.PI / 2}>
        <mesh><boxGeometry args={[0.36, 0.48, 0.02]} /><meshStandardMaterial color={C.woodDark} /></mesh>
        <mesh position={[0, -0.02, 0.012]}><planeGeometry args={[0.3, 0.38]} /><meshStandardMaterial color={C.snow} /></mesh>
        {[0, 1, 2, 3].map((k) => (
          <mesh key={k} position={[0, 0.1 - k * 0.07, 0.014]}>
            <planeGeometry args={[0.22, 0.018]} />
            <meshBasicMaterial color={k < 2 ? C.alarm : C.pine} />
          </mesh>
        ))}
      </group>
      {/* magnifier on a stand */}
      <group position={[0.05, 0.81, -0.35]}>
        <mesh position={[0, 0.2, 0]}><cylinderGeometry args={[0.012, 0.012, 0.4, 6]} /><meshStandardMaterial color={C.spruce} /></mesh>
        <group ref={glass} position={[0, 0.48, 0]}>
          <mesh><torusGeometry args={[0.16, 0.022, 10, 32]} /><meshStandardMaterial color="#b89040" metalness={0.7} roughness={0.3} /></mesh>
          <mesh><circleGeometry args={[0.15, 32]} /><meshPhysicalMaterial color={C.glass} transparent opacity={0.35} roughness={0} side={THREE.DoubleSide} /></mesh>
        </group>
      </group>
      <Droid position={[0.9, 0, 0.6]} body={C.pine} eye="#bfe9da" visor reduced={reduced} phase={1.7} />
      {/* verdict lamp over the door */}
      <mesh position={[0.8, 2.2, -D / 2 + 0.66]}>
        <sphereGeometry args={[0.1, 16, 12]} />
        <meshStandardMaterial color={status} emissive={status} emissiveIntensity={1.6} toneMapped={false} />
      </mesh>
      <pointLight position={[0.8, 2.05, -D / 2 + 0.9]} color={status} intensity={1.6} distance={2.4} decay={2} />
    </group>
  );
}

// ---------- room 5: the loading dock, PRs leave on a sleigh ----------
function Gift({ position, color }: { position: [number, number, number]; color: string }) {
  return (
    <group position={position}>
      <mesh castShadow><boxGeometry args={[0.34, 0.3, 0.34]} /><meshStandardMaterial color={color} roughness={0.7} /></mesh>
      <mesh><boxGeometry args={[0.35, 0.31, 0.06]} /><meshStandardMaterial color={C.lantern} /></mesh>
      <mesh><boxGeometry args={[0.06, 0.31, 0.35]} /><meshStandardMaterial color={C.lantern} /></mesh>
    </group>
  );
}

function Sleigh({ gifts, progress, reduced }: { gifts: number; progress: MutableRefObject<number>; reduced: boolean }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    if (!ref.current) return;
    // In the closing view the sleigh rolls out of the dock into the snow.
    const goal = progress.current > 5.4 ? 2.4 : 0;
    ref.current.position.x += (goal - ref.current.position.x) * (reduced ? 1 : 1 - Math.exp(-delta * 1.5));
  });
  const colors = [C.alarm, C.pine, '#3d5a80', C.alarm, C.pine];
  return (
    <group position={[cx(4) + 0.2, 0, 0.4]}>
      <group ref={ref}>
        {/* runners */}
        {[-0.38, 0.38].map((z) => (
          <group key={z} position={[0, 0.06, z]}>
            <mesh castShadow><boxGeometry args={[1.9, 0.05, 0.06]} /><meshStandardMaterial color={C.spruce} /></mesh>
            <mesh position={[0.95, 0.2, 0]} rotation-z={Math.PI / 2}>
              <torusGeometry args={[0.2, 0.03, 8, 16, Math.PI]} />
              <meshStandardMaterial color={C.spruce} />
            </mesh>
          </group>
        ))}
        {/* body */}
        <mesh position={[-0.1, 0.38, 0]} castShadow>
          <boxGeometry args={[1.5, 0.42, 0.86]} />
          <meshStandardMaterial color={C.alarm} roughness={0.6} />
        </mesh>
        <mesh position={[-0.82, 0.68, 0]} castShadow>
          <boxGeometry args={[0.12, 0.62, 0.86]} />
          <meshStandardMaterial color={C.alarm} roughness={0.6} />
        </mesh>
        <mesh position={[-0.1, 0.6, 0]}>
          <boxGeometry args={[1.52, 0.04, 0.88]} />
          <meshStandardMaterial color={C.lantern} />
        </mesh>
        {Array.from({ length: Math.min(gifts, 5) }, (_, k) => (
          <Gift key={k} position={[-0.5 + (k % 3) * 0.38, 0.77 + Math.floor(k / 3) * 0.3, k % 2 ? 0.18 : -0.16]} color={colors[k]} />
        ))}
      </group>
      {/* dock door frame and rolled-up shutter on the open end */}
      <mesh position={[ROOM / 2 - 0.2, H / 2, -1.5]} castShadow><boxGeometry args={[0.16, H, 0.16]} /><meshStandardMaterial color={C.spruce} /></mesh>
      <mesh position={[ROOM / 2 - 0.2, H - 0.12, -0.4]} castShadow><boxGeometry args={[0.24, 0.24, 2.4]} /><meshStandardMaterial color={C.steel} /></mesh>
      {/* crates */}
      <mesh position={[-1.4, 0.3, -1.4]} castShadow><boxGeometry args={[0.6, 0.6, 0.6]} /><meshStandardMaterial color={C.wood} /></mesh>
      <mesh position={[-0.85, 0.22, -1.55]} castShadow><boxGeometry args={[0.44, 0.44, 0.44]} /><meshStandardMaterial color="#c9a274" /></mesh>
    </group>
  );
}

// ---------- outside ----------
function Pine({ position, s = 1 }: { position: [number, number, number]; s?: number }) {
  return (
    <group position={position} scale={s}>
      <mesh position={[0, 0.2, 0]} castShadow><cylinderGeometry args={[0.08, 0.1, 0.4, 8]} /><meshStandardMaterial color={C.woodDark} /></mesh>
      {[0, 1, 2].map((k) => (
        <mesh key={k} position={[0, 0.65 + k * 0.42, 0]} castShadow>
          <coneGeometry args={[0.7 - k * 0.18, 0.8, 8]} />
          <meshStandardMaterial color={k === 2 ? '#3f7a64' : C.pine} roughness={0.9} flatShading />
        </mesh>
      ))}
      <mesh position={[0, 1.75, 0]}><coneGeometry args={[0.2, 0.25, 8]} /><meshStandardMaterial color={C.snow} flatShading /></mesh>
    </group>
  );
}

function Snow({ reduced }: { reduced: boolean }) {
  const ref = useRef<THREE.Points>(null);
  const count = 900;
  const positions = useMemo(() => {
    const a = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      a[i * 3] = MID + (Math.random() - 0.5) * 40;
      a[i * 3 + 1] = Math.random() * 12;
      a[i * 3 + 2] = 2.8 + Math.random() * 14; // in front of the building, never inside the rooms
    }
    return a;
  }, []);
  useFrame((_, delta) => {
    if (!ref.current || reduced) return;
    const p = ref.current.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < count; i++) {
      let y = p.getY(i) - delta * (0.5 + (i % 7) * 0.08);
      if (y < 0) y = 12;
      p.setY(i, y);
      p.setX(i, p.getX(i) + Math.sin(y + i) * delta * 0.1);
    }
    p.needsUpdate = true;
  });
  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial color="#ffffff" size={0.07} sizeAttenuation transparent opacity={0.9} depthWrite={false} />
    </points>
  );
}

function Outside() {
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[MID, -0.5, 0]} receiveShadow>
        <planeGeometry args={[160, 160]} />
        <meshStandardMaterial color={C.snow} roughness={1} />
      </mesh>
      {[
        [-4.2, -3.6, 1.2], [-3.4, 1.6, 0.9], [2, -4.4, 1.4], [7.5, -4.8, 1.1], [12.8, -4.2, 1.5], [17, -4.6, 1],
        [23.5, -2.5, 1.3], [24.6, 1.8, 0.9], [-5.5, -1, 1.5],
      ].map(([x, z, s], k) => (
        <Pine key={k} position={[x, -0.5, z]} s={s} />
      ))}
    </group>
  );
}

// Glow on the unlit parts only (droid eyes, attack beams, inspection lamp): they are toneMapped={false}
// with emissive > 1, so a threshold above 1 leaves the lit, snowy scene alone.
function Effects() {
  return (
    <EffectComposer multisampling={4}>
      <Bloom mipmapBlur luminanceThreshold={1.05} luminanceSmoothing={0.2} intensity={0.7} radius={0.55} />
    </EffectComposer>
  );
}

export default function Scene({ data, progress, reduced, active = true }: {
  data: WorkshopData; progress: MutableRefObject<number>; reduced: boolean; active?: boolean;
}) {
  const verdicts = data.attacks.map((a) => a.verdict).filter(Boolean) as string[];
  const allPass = verdicts.length > 0 && verdicts.every((v) => /pass|skipped/i.test(v));
  // Start sharp; if the device can't hold the frame rate, drop resolution, then the effects.
  const [dpr, setDpr] = useState(1.75);
  const [fx, setFx] = useState(true);
  return (
    <Canvas
      shadows="percentage"
      dpr={dpr}
      frameloop={active ? 'always' : 'never'}
      camera={{ position: STOPS[0].pos, fov: 32, near: 0.1, far: 200 }}
      gl={{ antialias: false, powerPreference: 'high-performance' }}
      aria-hidden
    >
      <PerformanceMonitor
        onDecline={() => setDpr((d) => Math.max(1, d - 0.5))}
        onFallback={() => { setDpr(1); setFx(false); }}
        flipflops={3}
      />
      <color attach="background" args={[C.frost]} />
      <fog attach="fog" args={[C.frost, 32, 75]} />
      <hemisphereLight args={['#eef3f7', '#7f93a0', 1.1]} />
      <directionalLight
        position={[MID + 8, 18, 10]}
        intensity={1.7}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-camera-left={-16}
        shadow-camera-right={16}
        shadow-camera-top={10}
        shadow-camera-bottom={-10}
      />
      <Rig progress={progress} reduced={reduced} />
      <Outside />
      <Shell />
      <Mailroom cards={1 + data.attacks.filter((a) => a.before).length} reduced={reduced} />
      <Sandbox attacks={data.attacks} progress={progress} reduced={reduced} />
      <Workbench reduced={reduced} />
      <Inspection allPass={allPass} reduced={reduced} />
      <Sleigh gifts={data.prs} progress={progress} reduced={reduced} />
      <Snow reduced={reduced} />
      {fx ? <Effects /> : null}
    </Canvas>
  );
}
