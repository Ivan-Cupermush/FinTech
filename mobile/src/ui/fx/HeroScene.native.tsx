import { Canvas, useFrame, useThree } from '@react-three/fiber/native';
import { Component, useMemo, useRef, type ReactNode } from 'react';
import { View } from 'react-native';
import * as THREE from 'three';
import { heroColors, heroMarkPlacement, hexToRgb, type HeroVariant } from '../../lib/fx';

/**
 * Живой градиент — наш шейдер по мотивам ShaderGradient: сама библиотека
 * работает только в браузере, поэтому в приложении те же три цвета
 * текут в собственном фрагментном шейдере на React Three Fiber.
 */
const vertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}`;

const sky = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

vec3 skyAt(vec2 uv) {
  float t = uTime * 0.07;
  float n = noise(uv * 2.2 + vec2(t, -t * 0.7)) * 0.6 + noise(uv * 4.5 - vec2(t * 1.3, t)) * 0.4;
  float band = smoothstep(0.1, 0.9, uv.x * 0.55 + (1.0 - uv.y) * 0.55 + (n - 0.5) * 0.9);
  vec3 col = mix(uC1, uC2, band);
  float glow = 1.0 - smoothstep(0.0, 0.6, distance(uv, vec2(0.18 + 0.08 * sin(t * 3.0), 0.82 + 0.05 * cos(t * 2.0))));
  col = mix(col, uC3, glow * 0.75);
  return col;
}`;

const fragment = /* glsl */ `${sky}
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(skyAt(vUv), 1.0);
}`;

// Expo GL cannot allocate the multisampled target used by Three's transmission pass.
// Re-evaluate the header gradient along the bent ray instead of copying the screen.
const glassVertex = /* glsl */ `
varying vec3 vNormalView;
varying vec3 vEye;
varying vec4 vClip;
void main() {
  vec4 pos = modelViewMatrix * vec4(position, 1.0);
  vEye = -pos.xyz;
  vNormalView = normalMatrix * normal;
  vClip = projectionMatrix * pos;
  gl_Position = vClip;
}`;

const glassFragment = /* glsl */ `${sky}
varying vec3 vNormalView;
varying vec3 vEye;
varying vec4 vClip;
void main() {
  vec3 n = normalize(vNormalView);
  vec3 eye = normalize(vEye);
  vec3 r = reflect(-eye, n);
  vec3 ray = refract(-eye, n, 1.0 / 1.47);
  float facing = clamp(dot(eye, n), 0.0, 1.0);
  float fresnel = 0.046 + 0.954 * pow(1.0 - facing, 3.2);
  vec2 uv = 0.5 + 0.5 * vClip.xy / vClip.w;
  vec2 bend = (ray.xy + eye.xy) * (0.25 + 0.09 * facing);
  vec3 tint = skyAt(clamp(uv + bend, 0.0, 1.0));
  vec3 glass = mix(tint * 0.82, vec3(0.74, 0.98, 1.0), fresnel * 0.89);
  float top = pow(max(0.0, dot(r, normalize(vec3(-0.56, 0.77, 0.58)))), 18.0);
  float strip = 1.0 - smoothstep(0.018, 0.105, abs(dot(r, vec3(0.42, 0.83, 0.27)) - 0.5));
  float rim = 1.0 - smoothstep(0.02, 0.15, abs(r.y + 0.68));
  glass += vec3(0.86, 1.0, 0.98) * (0.33 * strip + 0.68 * top);
  glass += vec3(0.42, 0.73, 1.0) * (0.32 * rim + 0.14 * facing);
  gl_FragColor = vec4(glass, 1.0);
}`;

function useSky(variant: HeroVariant, animate: boolean) {
  const colors = heroColors(variant);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 8 },
      uC1: { value: new THREE.Vector3(...hexToRgb(colors[0])) },
      uC2: { value: new THREE.Vector3(...hexToRgb(colors[1])) },
      uC3: { value: new THREE.Vector3(...hexToRgb(colors[2])) },
    }),
    [colors],
  );
  useFrame((_, delta) => {
    if (animate) uniforms.uTime.value += Math.min(delta, 0.1);
  });
  return uniforms;
}

function Background({ animate, variant, mark }: { animate: boolean; variant: HeroVariant; mark: boolean }) {
  const uniforms = useSky(variant, animate);
  return (
    <>
      <mesh renderOrder={-1} frustumCulled={false}>
        <planeGeometry args={[2, 2]} />
        <shaderMaterial vertexShader={vertex} fragmentShader={fragment} uniforms={uniforms} depthWrite={false} />
      </mesh>
      {mark && <BrandMark animate={animate} uniforms={uniforms} />}
    </>
  );
}

/** Знак «o›» в объёме, как на сайте: стеклянное кольцо и белая стрелка. */
function BrandMark({ animate, uniforms }: { animate: boolean; uniforms: ReturnType<typeof useSky> }) {
  const group = useRef<THREE.Group>(null);
  const { size } = useThree();
  const place = heroMarkPlacement(size.width, size.height);
  useFrame(({ clock }) => {
    if (!group.current || !animate) return;
    const t = clock.getElapsedTime();
    group.current.rotation.y = Math.sin(t * 0.6) * 0.35;
    group.current.rotation.x = Math.cos(t * 0.5) * 0.12;
    group.current.position.y = place.y + Math.sin(t * 1.1) * 0.06;
  });
  return (
    <group ref={group} position={[place.x, place.y, 0]} scale={place.scale}>
      <mesh position={[-0.5, 0, 0]}>
        <torusGeometry args={[0.62, 0.24, 32, 96]} />
        <shaderMaterial vertexShader={glassVertex} fragmentShader={glassFragment} uniforms={uniforms} />
      </mesh>
      <group position={[1.02, 0, 0.1]}>
        {[1, -1].map((s) => (
          <mesh key={s} position={[-0.21, 0.21 * s, 0]} rotation={[0, 0, (Math.PI / 4) * s]}>
            <capsuleGeometry args={[0.12, 0.6, 8, 24]} />
            <meshPhysicalMaterial color="#e4e8ff" roughness={0.18} clearcoat={1} clearcoatRoughness={0.08} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Сбой GL (старый телефон, потеря контекста) — тихо остаёмся на статичном градиенте. */
class GlBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function HeroScene({ animate, mark = true, variant = 'hero' }: { animate: boolean; mark?: boolean; variant?: HeroVariant }) {
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} pointerEvents="none">
      <GlBoundary>
        <Canvas flat linear frameloop={animate ? 'always' : 'demand'} camera={{ position: [0, 0, 5], fov: 45 }} gl={{ antialias: false }}>
          <ambientLight intensity={1.2} />
          <directionalLight position={[3, 4, 5]} intensity={2.4} />
          <directionalLight position={[-4, -1, 3]} intensity={0.8} color="#b9c3ff" />
          <Background animate={animate} variant={variant} mark={mark} />
        </Canvas>
      </GlBoundary>
    </View>
  );
}
