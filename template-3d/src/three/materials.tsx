import { useMemo } from 'react';
import * as THREE from 'three';

/**
 * Materials that look right under the Stage's light. Put one inside a mesh, after its geometry:
 *
 *   <mesh geometry={shard(2, 0.3)}><Ice /></mesh>
 *
 * Ice and Glass bend what is behind them, so they need something behind them to bend: a
 * Backdrop, a Glow line, other things. They cost the most to draw: a handful of large pieces,
 * not hundreds.
 */

/** Clear ice: bends and splits light, blue where it is thick. `frost` 0 is polished, 0.4 is frozen over. */
export function Ice({ tint = '#8ec9ff', frost = 0.05 }: { tint?: string; frost?: number }) {
  return (
    <meshPhysicalMaterial
      color="#f3faff"
      transmission={1}
      thickness={1.6}
      ior={1.31}
      dispersion={3}
      roughness={frost}
      attenuationColor={tint}
      attenuationDistance={2.2}
      clearcoat={1}
      clearcoatRoughness={0.08}
      envMapIntensity={1.2}
      flatShading
    />
  );
}

/** Window or lens glass. `tint` colours what is seen through it. */
export function Glass({ tint = '#ffffff', frost = 0 }: { tint?: string; frost?: number }) {
  return <meshPhysicalMaterial color="#ffffff" transmission={1} thickness={0.5} ior={1.5} roughness={frost} attenuationColor={tint} attenuationDistance={1.2} envMapIntensity={1} />;
}

/**
 * Metal. `polish` 1 is a mirror, 0.4 is dull. `brushed` (0 to 1) gives it the fine lines of
 * worked metal, which is what keeps brass, steel and aluminium from looking like plastic:
 * 0.5 for a turned or brushed part, 0 for a mirror.
 */
export function Metal({ color = '#c8ccd2', polish = 0.8, brushed = 0 }: { color?: string; polish?: number; brushed?: number }) {
  const lines = brushed > 0 ? brushLines() : null;
  return (
    <meshStandardMaterial
      color={color}
      metalness={1}
      roughness={lines ? Math.min(1, (1 - polish) * 1.6 + 0.12) : 1 - polish}
      roughnessMap={lines}
      bumpMap={lines}
      bumpScale={lines ? 0.35 * brushed : 0}
      envMapIntensity={1.1}
    />
  );
}

let brush: THREE.DataTexture | null = null;
/** Fine lines along one direction, made once in code: lighter and darker streaks that the light catches differently. */
function brushLines(): THREE.DataTexture {
  if (brush) return brush;
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    // One streak per row, with slower waves under it so the lines gather into bands.
    const row = Math.sin(y * 12.9898) * 43758.5453;
    const streak = row - Math.floor(row);
    const band = 0.5 + 0.5 * Math.sin(y * 0.19) * Math.sin(y * 0.047 + 1.3);
    for (let x = 0; x < size; x++) {
      const fleck = Math.sin((x + y * 57) * 78.233) * 43758.5453;
      const v = Math.round(255 * Math.min(1, 0.42 + streak * 0.34 + band * 0.18 + (fleck - Math.floor(fleck)) * 0.06));
      data.set([v, v, v, 255], (y * size + x) * 4);
    }
  }
  brush = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  brush.wrapS = brush.wrapT = THREE.RepeatWrapping;
  brush.repeat.set(1, 3);
  brush.magFilter = THREE.LinearFilter;
  brush.minFilter = THREE.LinearMipmapLinearFilter;
  brush.generateMipmaps = true;
  brush.anisotropy = 8;
  brush.needsUpdate = true;
  return brush;
}

/** A matt, solid surface: stone, clay, paper, plastic. */
export function Matt({ color = '#d9d6cf', sheen = 0.15 }: { color?: string; sheen?: number }) {
  return <meshStandardMaterial color={color} metalness={0} roughness={1 - sheen} />;
}

/** Light itself: a line, a ring, a screen. Brighter than white, so the Stage's bloom gives it a glow. `strength` 1 has none, 3 glows clearly. */
export function Glow({ color = '#9fd6ff', strength = 2.5 }: { color?: string; strength?: number }) {
  const bright = useMemo(() => new THREE.Color(color).multiplyScalar(strength), [color, strength]);
  return <meshBasicMaterial color={bright} toneMapped={false} />;
}
