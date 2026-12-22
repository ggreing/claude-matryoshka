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

/** Metal. `polish` 1 is a mirror, 0.4 is brushed. */
export function Metal({ color = '#c8ccd2', polish = 0.8 }: { color?: string; polish?: number }) {
  return <meshStandardMaterial color={color} metalness={1} roughness={1 - polish} envMapIntensity={1.1} />;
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
