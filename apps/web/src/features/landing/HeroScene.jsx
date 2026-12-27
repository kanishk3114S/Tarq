import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { CapsuleGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Vector3 } from 'three';
import { BAR_WIDTH, BARS, STAGE } from './voices.js';

const FOV = 24;
const DEPTH = 17;
/** Bars turn a little towards the line, so their sides catch the light. */
const TURN = 0.5;
/** How far around the mouse a voice reacts, in stage units, and how strongly. */
const REACH = 130;
const LIFT = 0.4;
const TWIST = 0.7;
/** No bar grows past the stage. */
const TALLEST = STAGE.height - 24;
/** How quickly bars settle, per second. */
const SETTLE = 9;
const REST_LIGHT = [0, 170, 260];

const vertexShader = /* glsl */ `
  attribute float aX, aHeight, aTurn, aSide, aStrength;
  uniform vec2 uSize;
  varying vec3 vNormal, vPlace;
  varying float vAlong, vSide, vStrength;
  void main() {
    // The capsule is one unit thick. Its two ends are moved apart, so they stay round at any height.
    float end = sign(position.y);
    vec3 at = vec3(position.x * uSize.x, (position.y - end * 0.5) * uSize.x + end * (aHeight * 0.5 - uSize.x), position.z * uSize.y);
    vec3 n = normalize(vec3(normal.x / uSize.x, normal.y / uSize.x, normal.z / uSize.y));
    float c = cos(aTurn), s = sin(aTurn);
    mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
    vPlace = turn * at + vec3(aX, 0.0, 0.0);
    vNormal = turn * n;
    vAlong = at.y / (aHeight * 0.5);
    vSide = aSide;
    vStrength = aStrength;
    gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.0);
  }
`;
const fragmentShader = /* glsl */ `
  uniform vec3 uFor, uAgainst, uWhite, uLight;
  varying vec3 vNormal, vPlace;
  varying float vAlong, vSide, vStrength;
  void main() {
    vec3 n = normalize(vNormal);
    vec3 view = normalize(cameraPosition - vPlace);
    vec3 light = normalize(uLight - vPlace);
    float edge = pow(1.0 - abs(dot(n, view)), 1.8);
    float shine = pow(max(dot(n, normalize(light + view)), 0.0), 26.0);
    float near = 1.0 - smoothstep(40.0, 420.0, distance(uLight.xy, vPlace.xy));
    float tips = pow(abs(vAlong), 5.0) * (vAlong > 0.0 ? 1.0 : 0.5);
    vec3 color = mix(uFor, uAgainst, vSide);
    color = mix(color, uWhite, clamp(shine * 0.75 + edge * 0.22, 0.0, 0.85));
    float alpha = vStrength * (0.26 + edge * 0.5 + tips * 0.4 + near * 0.16) + shine * 0.5 * vStrength;
    gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.96));
  }
`;

const token = (name) => {
  const hex = getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim();
  // Colours go to the screen as they are written in tokens.css, without conversion.
  return new Vector3(...[1, 3, 5].map((from) => parseInt(hex.slice(from, from + 2), 16) / 255));
};
const restingTurn = ({ side }) => (side === 'for' ? TURN : -TURN);

function Voices({ onReady }) {
  const { gl, camera, size, invalidate } = useThree();
  const painted = useRef(false);
  const mouse = useRef(null);
  const material = useRef(null);
  // The same fit as the drawing: the height fills the box, with the line in the middle.
  const scale = size.height / STAGE.height;

  const geometry = useMemo(() => {
    const capsule = new CapsuleGeometry(1, 1, 5, 18);
    const bars = new InstancedBufferGeometry();
    bars.index = capsule.index;
    bars.setAttribute('position', capsule.getAttribute('position'));
    bars.setAttribute('normal', capsule.getAttribute('normal'));
    const attribute = (read) => new InstancedBufferAttribute(Float32Array.from(BARS, read), 1);
    bars.setAttribute(
      'aX',
      attribute(({ x }) => x),
    );
    bars.setAttribute(
      'aHeight',
      attribute(({ height }) => height),
    );
    bars.setAttribute('aTurn', attribute(restingTurn));
    bars.setAttribute(
      'aSide',
      attribute(({ side }) => Number(side === 'against')),
    );
    bars.setAttribute(
      'aStrength',
      attribute(({ strength }) => strength),
    );
    bars.instanceCount = BARS.length;
    return bars;
  }, []);
  const uniforms = useMemo(
    () => ({
      uSize: { value: [BAR_WIDTH / 2, DEPTH / 2] },
      uFor: { value: token('for') },
      uAgainst: { value: token('against') },
      uWhite: { value: token('text') },
      uLight: { value: new Vector3(...REST_LIGHT) },
    }),
    [],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);

  useEffect(() => {
    camera.position.set(0, 0, size.height / 2 / Math.tan((FOV * Math.PI) / 360) / scale);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, size, scale, invalidate]);

  useEffect(() => {
    // The two cards lie on top of the canvas, so the mouse is followed on the box around both.
    const box = gl.domElement.closest('[data-scene]');
    const move = ({ clientX, clientY, pointerType }) => {
      if (pointerType !== 'mouse') return;
      const { left, top, width, height } = box.getBoundingClientRect();
      mouse.current = [(clientX - left - width / 2) / scale, (top + height / 2 - clientY) / scale];
      invalidate();
    };
    const leave = () => {
      mouse.current = null;
      invalidate();
    };
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerleave', leave);
    return () => {
      box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerleave', leave);
    };
  }, [gl, scale, invalidate]);

  useFrame((_, delta) => {
    const step = 1 - Math.exp(-SETTLE * Math.min(delta, 0.05));
    let moving = false;
    const settle = (value, goal, close) => {
      if (Math.abs(goal - value) < close) return goal;
      moving = true;
      return value + (goal - value) * step;
    };
    const heights = geometry.getAttribute('aHeight');
    const turns = geometry.getAttribute('aTurn');
    BARS.forEach((bar, index) => {
      const away = mouse.current ? (bar.x - mouse.current[0]) / REACH : Infinity;
      const pull = Math.exp(-away * away);
      const lean = Number.isFinite(away) ? pull * Math.sign(away) * -TWIST : 0;
      heights.array[index] = settle(heights.array[index], Math.min(TALLEST, bar.height * (1 + LIFT * pull)), 0.2);
      turns.array[index] = settle(turns.array[index], restingTurn(bar) + lean, 0.004);
    });
    heights.needsUpdate = true;
    turns.needsUpdate = true;
    const light = material.current.uniforms.uLight.value;
    const goal = mouse.current ? [...mouse.current, 150] : REST_LIGHT;
    light.set(settle(light.x, goal[0], 0.5), settle(light.y, goal[1], 0.5), settle(light.z, goal[2], 0.5));
    if (moving) invalidate();
    if (!painted.current) {
      painted.current = true;
      // After this frame has reached the screen, the drawing below can go.
      requestAnimationFrame(onReady);
    }
  });

  return (
    <mesh geometry={geometry} frustumCulled={false}>
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        uniforms={uniforms}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
      />
    </mesh>
  );
}

/**
 * The hero drawing as rods of glass that rise and turn where the mouse is: one draw call. It draws a frame only when
 * something moves, so it costs nothing while it stands still, is off screen or sits in a hidden tab. Loaded by
 * HeroVisual after the page has painted (3D-01).
 * @param {{onReady: () => void, onLost: () => void}} props
 */
export default function HeroScene({ onReady, onLost }) {
  return (
    <Canvas
      aria-hidden="true"
      frameloop="demand"
      dpr={[1, 1.5]}
      flat
      camera={{ fov: FOV, near: 10, far: 4000, position: [0, 0, 940] }}
      gl={{ antialias: true, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true }}
      onCreated={({ gl }) => gl.domElement.addEventListener('webglcontextlost', onLost, { once: true })}
    >
      <Voices onReady={onReady} />
    </Canvas>
  );
}
