// Real-time 3D "interviewer" orb for the story landing page (three.js, lazy-loaded).
// The orb is a noise-displaced sphere whose faces can fly apart ("shatter"), circled by thin
// rings and a particle shell. Its position, size and mood follow the story's scroll progress
// through a short list of keyframes; time adds breathing and orbiting on top.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { clamp, lerp } from '../../lib/scroll.js';

// Keyframes by story progress. fx/fy: position in the content column (-1..1), r: radius as a
// fraction of the stage height. agit = agitated surface, think = fast orbit, dim, shatter.
const DESKTOP = [
  { p: 0.0, fx: 0.52, fy: 0.0, r: 0.27, agit: 0, think: 0, dim: 0, shatter: 0 },
  { p: 0.09, fx: 0.52, fy: 0.0, r: 0.27, agit: 0, think: 0, dim: 0, shatter: 0 },
  { p: 0.19, fx: -0.5, fy: 0.0, r: 0.24, agit: 1, think: 0.2, dim: 0.5, shatter: 0 },
  { p: 0.25, fx: -0.5, fy: 0.0, r: 0.24, agit: 1, think: 0.2, dim: 0.5, shatter: 0 },
  { p: 0.33, fx: 0.5, fy: 0.04, r: 0.3, agit: 0, think: 0.1, dim: 0.45, shatter: 0 },
  { p: 0.43, fx: 0.5, fy: 0.04, r: 0.3, agit: 0, think: 0.1, dim: 0.45, shatter: 0 },
  { p: 0.51, fx: -0.5, fy: 0.0, r: 0.3, agit: 0.15, think: 1, dim: 0.4, shatter: 0 },
  { p: 0.61, fx: -0.5, fy: 0.0, r: 0.3, agit: 0.15, think: 1, dim: 0.4, shatter: 0 },
  { p: 0.69, fx: 0.5, fy: 0.0, r: 0.29, agit: 0, think: 0.4, dim: 0.45, shatter: 0 },
  { p: 0.79, fx: 0.5, fy: 0.0, r: 0.29, agit: 0, think: 0.4, dim: 0.45, shatter: 0 },
  { p: 0.88, fx: -0.5, fy: 0.0, r: 0.25, agit: 0, think: 0.2, dim: 0.35, shatter: 1 },
  { p: 1.0, fx: -0.5, fy: 0.0, r: 0.25, agit: 0, think: 0.2, dim: 0.35, shatter: 1 },
];
// Phones: the orb stays in the upper half, text sits in a card at the bottom.
const MOBILE = DESKTOP.map((k) => ({ ...k, fx: 0, fy: 0.42, r: k.r * 0.62 }));

const smooth = (t) => t * t * (3 - 2 * t);
function sample(frames, p) {
  let i = 0;
  while (i < frames.length - 2 && p > frames[i + 1].p) i++;
  const a = frames[i];
  const b = frames[i + 1];
  const t = smooth(clamp((p - a.p) / (b.p - a.p || 1)));
  const out = {};
  for (const k of Object.keys(a)) out[k] = lerp(a[k], b[k], t);
  return out;
}

const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

const VERT = /* glsl */ `
uniform float uTime, uAgit, uThink, uShatter;
attribute vec3 aCenter; // direction of the plate this triangle belongs to
attribute float aRand;  // per-plate random
varying vec3 vNormal;
varying vec3 vView;
varying float vNoise;
varying float vShard;
${NOISE}
void main() {
  vec3 dir = normalize(position);
  float speed = 0.22 + uThink * 0.5 + uAgit * 1.0;
  float nz = snoise(dir * 1.1 + vec3(uTime * speed * 0.6, uTime * speed * 0.4, 0.0));
  float amp = 0.035 + uAgit * 0.12 + uThink * 0.025;

  // Shatter: the surface splits into curved plates that drift a short way out from the core.
  float s = uShatter * (0.22 + aRand * 0.38);
  vec3 p = position * (1.0 - uShatter * 0.06) + aCenter * s;
  p += dir * nz * amp * (1.0 - uShatter * 0.7);

  vNoise = nz;
  vShard = s;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vView = -mv.xyz;
  vNormal = normalize(normalMatrix * dir);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform float uTime, uDim, uShatter;
uniform vec3 uA, uB, uRim;
varying vec3 vNormal;
varying vec3 vView;
varying float vNoise;
varying float vShard;
void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  vec3 L = normalize(vec3(-0.55, 0.65, 0.55));
  float fres = pow(1.0 - max(dot(n, v), 0.0), 2.6);
  float t = smoothstep(-0.9, 0.9, n.y * 0.75 + n.x * 0.3 + vNoise * 0.35);
  vec3 col = mix(uB, uA, t);
  col *= 0.88 + 0.12 * sin(vNoise * 6.0 - uTime * 0.6);   // faint flowing bands
  col *= 0.45 + 0.75 * max(dot(n, L), 0.0);                // soft key light
  col += uRim * fres * 1.1;                                 // rim light
  col += vec3(1.0) * pow(max(dot(reflect(-L, n), v), 0.0), 28.0) * 0.55; // highlight
  col *= 1.0 - uDim * 0.5;
  gl_FragColor = vec4(col, 1.0);
}`;

function glowTexture(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.35, outer);
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Seeded random so the particle shell looks the same on every visit.
function rng(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

// poseRef: optional; when given, the orb sits centred instead of following the scroll story.
// poseRef.current = { r: radius as a fraction of the stage height, fy: -1..1 up, think: 0..1 }.
export default function OrbScene({ progressRef, contentRef, voiceRef, poseRef, animate = true }) {
  const host = useRef(null);

  useEffect(() => {
    const el = host.current;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      el.dataset.failed = '1'; // CSS fallback orb stays visible
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    camera.position.set(0, 0, 8);
    const halfH = Math.tan(THREE.MathUtils.degToRad(35 / 2)) * 8; // world half-height at z=0

    const rig = new THREE.Group(); // positioned/scaled by keyframes
    scene.add(rig);

    // Core: non-indexed so every triangle can carry its own centre for the shatter effect.
    const geo = new THREE.IcosahedronGeometry(1, 18); // already non-indexed
    const pos = geo.attributes.position;
    const centers = new Float32Array(pos.count * 3);
    const rands = new Float32Array(pos.count);
    const rand = rng(7);
    // Plates: every triangle joins the nearest vertex of a coarse icosahedron (42 plates).
    const coarse = new THREE.IcosahedronGeometry(1, 1).attributes.position;
    const plates = [];
    for (let i = 0; i < coarse.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(coarse, i);
      if (!plates.some((q) => q.dir.distanceToSquared(v) < 1e-6)) plates.push({ dir: v, r: rand() });
    }
    const c = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 3) {
      c.set(
        pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2),
        pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2),
        pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2),
      ).normalize();
      let best = plates[0];
      for (const q of plates) if (q.dir.dot(c) > best.dir.dot(c)) best = q;
      for (let k = 0; k < 3; k++) {
        centers.set([best.dir.x, best.dir.y, best.dir.z], (i + k) * 3);
        rands[i + k] = best.r;
      }
    }
    geo.setAttribute('aCenter', new THREE.BufferAttribute(centers, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(rands, 1));
    const uniforms = {
      uTime: { value: 0 },
      uAgit: { value: 0 },
      uThink: { value: 0 },
      uShatter: { value: 0 },
      uDim: { value: 0 },
      uA: { value: new THREE.Color('#b5e61d') },
      uB: { value: new THREE.Color('#1d5a73') },
      uRim: { value: new THREE.Color('#f2ffd6') },
    };
    const core = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG }));
    rig.add(core);
    const inner = new THREE.Mesh(
      new THREE.SphereGeometry(0.82, 48, 48),
      new THREE.MeshBasicMaterial({ color: '#e4f9a8', transparent: true, opacity: 0 }),
    );
    rig.add(inner);

    // Soft glow behind the orb.
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture('rgba(198,244,50,0.45)', 'rgba(125,211,252,0.12)'),
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    glow.scale.setScalar(4.6);
    glow.position.z = -0.6;
    rig.add(glow);

    // Orbit rings.
    const rings = [];
    const ringDefs = [
      { r: 1.38, tilt: [1.2, 0.2], color: '#c6f432', speed: 0.25 },
      { r: 1.56, tilt: [1.45, -0.5], color: '#7dd3fc', speed: -0.18 },
      { r: 1.78, tilt: [1.0, 0.9], color: '#ffffff', speed: 0.12 },
    ];
    for (const d of ringDefs) {
      const pivot = new THREE.Group();
      pivot.rotation.set(d.tilt[0], d.tilt[1], 0);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(d.r, 0.0045, 8, 220),
        new THREE.MeshBasicMaterial({ color: d.color, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      // A bright "bead" travelling on each ring.
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 12), new THREE.MeshBasicMaterial({ color: d.color }));
      bead.position.x = d.r;
      ring.add(bead);
      pivot.add(ring);
      rig.add(pivot);
      rings.push({ ring, speed: d.speed, base: d.r });
    }

    // Particle shell.
    const N = 520;
    const pts = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const rad = 1.5 + rand() * 1.4;
      const s = Math.sqrt(1 - u * u);
      pts.set([rad * s * Math.cos(th), rad * u, rad * s * Math.sin(th)], i * 3);
    }
    const pgeo = new THREE.BufferGeometry();
    pgeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    const particles = new THREE.Points(pgeo, new THREE.PointsMaterial({
      size: 0.05, map: glowTexture('rgba(255,255,255,1)', 'rgba(198,244,50,0.35)'), transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.7, sizeAttenuation: true,
    }));
    rig.add(particles);

    // Layout -----------------------------------------------------------------------------
    let W = 1;
    let H = 1;
    const resize = () => {
      W = el.clientWidth || 1;
      H = el.clientHeight || 1;
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    let lastNow = performance.now();
    let t = 0;
    let think = 0;
    let talk = 0; // eases toward 1 while the voice demo is playing

    const draw = () => {
      const now = performance.now();
      const dt = Math.min((now - lastNow) / 1000, 0.05);
      lastNow = now;
      const mobile = W < 760;
      const pose = poseRef?.current;
      const k = pose
        ? { fx: 0, fy: pose.fy ?? 0, r: pose.r ?? 0.24, agit: 0, think: pose.think ?? 0, dim: 0, shatter: 0 }
        : sample(mobile ? MOBILE : DESKTOP, progressRef?.current ?? 0);
      think = lerp(think, k.think, 0.08);
      talk = lerp(talk, voiceRef?.current ? 1 : 0, 0.06);
      t += dt * (1 + think * 1.6);
      // Speech-like pulse: a couple of out-of-phase syllable rhythms.
      const voiceLevel = talk * (0.55 + 0.45 * Math.abs(Math.sin(t * 7.3) * Math.sin(t * 3.1 + 1)));

      // Map content-column fractions to world units at z = 0.
      const unit = (2 * halfH) / H; // world units per CSS px
      const contentW = contentRef?.current?.clientWidth || W;
      rig.position.set(k.fx * (contentW / 2) * unit, k.fy * (H / 2) * unit, 0);
      const scale = (k.r * H * unit) / 1; // orb radius = 1 at scale 1
      rig.scale.setScalar(scale * (1 + Math.sin(t * 1.1) * 0.012 + voiceLevel * 0.035));

      uniforms.uTime.value = t;
      uniforms.uAgit.value = k.agit + voiceLevel * 0.35;
      uniforms.uThink.value = think;
      uniforms.uShatter.value = k.shatter;
      uniforms.uDim.value = k.dim;
      core.rotation.y = t * 0.12;
      core.rotation.x = Math.sin(t * 0.2) * 0.15;

      for (const [i, r] of rings.entries()) {
        r.ring.rotation.z = t * r.speed * (1 + think * 2.5) + i;
        r.ring.scale.setScalar(1 + k.shatter * (0.12 + i * 0.05));
        r.ring.material.opacity = (0.22 + think * 0.22) * (1 - k.dim * 0.6);
      }
      particles.rotation.y = t * 0.05 * (1 + think * 3);
      particles.rotation.x = Math.sin(t * 0.07) * 0.2;
      particles.scale.setScalar(1 + k.shatter * 0.15 + k.agit * 0.08);
      inner.material.opacity = k.shatter * 0.9;
      inner.scale.setScalar(0.92 + Math.sin(t * 2.2) * 0.03);
      glow.material.opacity = 0.9 - k.dim * 0.5;

      renderer.render(scene, camera);
    };

    // Run only while the stage is on screen and the tab is visible.
    let raf = 0;
    let onScreen = true;
    const loop = () => {
      raf = 0;
      if (!onScreen || document.hidden) return;
      draw();
      if (animate) raf = requestAnimationFrame(loop);
    };
    const kick = () => !raf && (raf = requestAnimationFrame(loop));
    const io = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      if (onScreen) {
        lastNow = performance.now();
        kick();
      }
    });
    io.observe(el);
    document.addEventListener('visibilitychange', kick);
    draw();
    el.dataset.ready = '1';

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', kick);
      scene.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) {
          o.material.map?.dispose();
          o.material.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="orb-scene" ref={host} aria-hidden />;
}
