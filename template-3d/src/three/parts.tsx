import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { calm } from './motion';
import { rand } from './shapes';
import { usedAt } from './where';

/** The surroundings are not things to point at: the mouse and a press go through them to what is behind, or to the page. */
const still = () => null;

/**
 * Three lights that make form readable: a key from the front, a cool rim from behind that
 * draws the outline, and a low fill. Change the colours to the direction's, not the layout.
 */
export function Lighting({ warm = '#ffe2c4', cool = '#9fd2ff', power = 1 }: { warm?: string; cool?: string; power?: number }) {
  return (
    <>
      <directionalLight position={[4, 5, 6]} intensity={1.6 * power} color={warm} />
      <directionalLight position={[-5, 6, -7]} intensity={3 * power} color={cool} />
      <hemisphereLight args={[cool, '#0b0d12', 0.25 * power]} />
    </>
  );
}

/**
 * The far wall of the world: a large shell with a slow fall from one colour to another and a
 * band of light at eye height. It gives glass and ice something to bend, and keeps empty
 * space from being flat black.
 */
export function Backdrop({ top = '#0a1422', bottom = '#030508', band = '#3f76b8', strength = 0.5, name = 'Backdrop', ...rest }: { top?: string; bottom?: string; band?: string; strength?: number; name?: string }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) }, band: { value: new THREE.Color(band) }, strength: { value: strength } },
        vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader:
          'uniform vec3 top; uniform vec3 bottom; uniform vec3 band; uniform float strength; varying vec3 d;' +
          'void main(){ float h = d.y * 0.5 + 0.5; vec3 c = mix(bottom, top, smoothstep(0.2, 0.9, h)); c += band * strength * exp(-pow((d.y - 0.02) * 7.0, 2.0)); gl_FragColor = vec4(c, 1.0); }',
      }),
    [top, bottom, band, strength],
  );
  return (
    <mesh name={name} material={material} scale={60} renderOrder={-10} raycast={still} userData-around {...usedAt(rest)}>
      <sphereGeometry args={[1, 32, 16]} />
    </mesh>
  );
}

/** The ground as a faint grid that fades with distance. `height` is where it lies. */
export function Grid({ height = 0, color = '#6f9bc8', cell = 0.75, reach = 14, name = 'Grid', ...rest }: { height?: number; color?: string; cell?: number; reach?: number; name?: string }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { tint: { value: new THREE.Color(color) }, cell: { value: cell }, reach: { value: reach } },
        vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position, 1.0); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
        fragmentShader:
          'uniform vec3 tint; uniform float cell; uniform float reach; varying vec3 w;' +
          'void main(){ vec2 c = w.xz / cell; vec2 g = abs(fract(c - 0.5) - 0.5) / fwidth(c); float l = 1.0 - min(min(g.x, g.y), 1.0); float f = exp(-pow(length(w.xz) / reach, 2.0) * 3.0); gl_FragColor = vec4(tint, l * f * 0.35); }',
      }),
    [color, cell, reach],
  );
  return (
    <mesh name={name} rotation={[-Math.PI / 2, 0, 0]} position={[0, height, 0]} material={material} raycast={still} userData-around {...usedAt(rest)}>
      <planeGeometry args={[reach * 4, reach * 4]} />
    </mesh>
  );
}

/** The ground as a soft pool of light under the things that stand on it. */
export function Pool({ height = 0, color = '#2a4a73', size = 9, name = 'Pool', ...rest }: { height?: number; color?: string; size?: number; name?: string }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { tint: { value: new THREE.Color(color) } },
        vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform vec3 tint; varying vec2 u; void main(){ float d = length(u - 0.5) * 2.0; gl_FragColor = vec4(tint, pow(max(0.0, 1.0 - d), 2.2) * 0.9); }',
      }),
    [color],
  );
  return (
    <mesh name={name} rotation={[-Math.PI / 2, 0, 0]} position={[0, height, 0]} material={material} raycast={still} userData-around {...usedAt(rest)}>
      <planeGeometry args={[size * 2, size * 2]} />
    </mesh>
  );
}

/**
 * The soft dark patch under a thing that stands on the ground. Without it a thing seems to
 * hover. Put it at the thing's foot, a little wider than the thing.
 */
export function Shade({ position = [0, 0, 0], size = 2, strength = 0.55, name = 'Shade', ...rest }: { position?: [number, number, number]; size?: number; strength?: number; name?: string }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { strength: { value: strength } },
        vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform float strength; varying vec2 u; void main(){ float d = length(u - 0.5) * 2.0; gl_FragColor = vec4(0.0, 0.0, 0.0, smoothstep(1.0, 0.15, d) * strength); }',
      }),
    [strength],
  );
  return (
    <mesh name={name} rotation={[-Math.PI / 2, 0, 0]} position={[position[0], position[1] + 0.012, position[2]]} material={material} renderOrder={-1} raycast={still} userData-around {...usedAt(rest)}>
      <planeGeometry args={[size, size]} />
    </mesh>
  );
}

/** Fine specks drifting in the air: they give depth and catch the light. Hundreds, not tens of thousands. */
export function Dust({ count = 900, spread = [16, 7, 16], color = '#d8ecff', size = 0.02, name = 'Dust', ...rest }: { count?: number; spread?: [number, number, number]; color?: string; size?: number; name?: string }) {
  const ref = useRef<THREE.Points>(null);
  const geometry = useMemo(() => {
    const made = new THREE.BufferGeometry();
    const at = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      at[i * 3] = (rand(i) - 0.5) * spread[0];
      at[i * 3 + 1] = rand(i + 0.3) * spread[1];
      at[i * 3 + 2] = (rand(i + 0.7) - 0.5) * spread[2];
    }
    made.setAttribute('position', new THREE.BufferAttribute(at, 3));
    return made;
  }, [count, spread]);
  useFrame((_, delta) => {
    if (ref.current && !calm()) ref.current.rotation.y -= delta * 0.015;
  });
  return (
    <points name={name} ref={ref} geometry={geometry} raycast={still} userData-around {...usedAt(rest)}>
      <pointsMaterial size={size} color={color} transparent opacity={0.75} depthWrite={false} sizeAttenuation />
    </points>
  );
}
