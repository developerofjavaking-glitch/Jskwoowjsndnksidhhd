import * as THREE from 'three';
import { TILE_COUNT } from './blocks';
import { SimplexFbmNoise } from './noise';

export const OVERWORLD_HORIZON = new THREE.Color(0.69, 0.82, 0.95);
export const NETHER_HORIZON = new THREE.Color(0.32, 0.08, 0.05);

function createFallbackTileTexture(): THREE.DataTexture {
  const data = new Uint8Array(TILE_COUNT * 16 * 16 * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 160;
    data[i + 1] = 160;
    data[i + 2] = 160;
    data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, TILE_COUNT * 16, 16, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

export class WorldLook {
  readonly tilesTexture: THREE.Texture;
  readonly solid: THREE.ShaderMaterial;
  readonly water: THREE.ShaderMaterial;
  readonly lava: THREE.ShaderMaterial;
  readonly cloudsMaterial: THREE.ShaderMaterial;
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly loadedCallbacks: Array<() => void> = [];

  constructor() {
    this.tilesTexture = createFallbackTileTexture();

    const loader = new THREE.TextureLoader();
    loader.load(
      '/assets/tiles.png',
      (tex) => {
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
        tex.flipY = false;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.colorSpace = THREE.NoColorSpace;
        tex.needsUpdate = true;
        this.solid.uniforms.uTiles.value = tex;
        this.water.uniforms.uTiles.value = tex;
        this.lava.uniforms.uTiles.value = tex;
        for (const cb of this.loadedCallbacks) cb();
      },
      undefined,
      () => {
        // Keep fallback texture if offline
      },
    );

    const tileCountFloat = TILE_COUNT.toFixed(1);

    this.solid = new THREE.ShaderMaterial({
      uniforms: {
        uTiles: { value: this.tilesTexture },
        uFogColor: { value: OVERWORLD_HORIZON.clone() },
        uFogStart: { value: 36.0 },
        uFogEnd: { value: 60.0 },
      },
      vertexColors: true,
      side: THREE.FrontSide,
      vertexShader: /* glsl */ `
        attribute float aTile;
        varying vec2 vUv;
        varying float vTile;
        varying vec3 vColor;
        varying vec3 vWorld;

        void main() {
          vUv = uv;
          vTile = aTile;
          vColor = color;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uTiles;
        uniform vec3 uFogColor;
        uniform float uFogStart;
        uniform float uFogEnd;

        varying vec2 vUv;
        varying float vTile;
        varying vec3 vColor;
        varying vec3 vWorld;

        void main() {
          float tileIdx = floor(vTile + 0.5);
          float u = (tileIdx + clamp(vUv.x, 0.004, 0.996)) / ${tileCountFloat};
          float v = clamp(vUv.y, 0.004, 0.996);
          vec4 t = texture2D(uTiles, vec2(u, v));
          if (t.a < 0.5) discard;
          float d = length(vWorld.xz - cameraPosition.xz);
          float fogFactor = smoothstep(uFogStart, uFogEnd, d);
          vec3 lit = t.rgb * pow(max(vColor, vec3(0.0)), vec3(1.6));
          gl_FragColor = vec4(mix(lit, uFogColor, fogFactor), 1.0);
        }
      `,
    });

    this.water = new THREE.ShaderMaterial({
      uniforms: {
        uTiles: { value: this.tilesTexture },
        uFogColor: { value: OVERWORLD_HORIZON.clone() },
        uFogStart: { value: 36.0 },
        uFogEnd: { value: 60.0 },
        uTime: { value: 0.0 },
      },
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vColor;
        varying vec3 vWorld;

        void main() {
          vec3 pos = position;
          vec4 wp = modelMatrix * vec4(pos, 1.0);
          if (pos.y - floor(pos.y) > 0.4) {
            float wave = sin(wp.x * 0.9 + uTime * 1.9) * 0.03 + cos(wp.z * 0.85 + uTime * 1.4) * 0.025;
            wp.y += wave;
          }
          vWorld = wp.xyz;
          vColor = color;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uTiles;
        uniform vec3 uFogColor;
        uniform float uFogStart;
        uniform float uFogEnd;
        uniform float uTime;

        varying vec3 vColor;
        varying vec3 vWorld;

        vec4 sampleWater(vec2 uv) {
          float u = (5.0 + clamp(fract(uv.x), 0.006, 0.994)) / ${tileCountFloat};
          float v = clamp(fract(uv.y), 0.006, 0.994);
          return texture2D(uTiles, vec2(u, v));
        }

        void main() {
          vec2 uv1 = vWorld.xz * 0.5 + vec2(uTime * 0.035, uTime * 0.022);
          vec2 uv2 = vWorld.xz * 0.35 + vec2(-uTime * 0.02, uTime * 0.03);
          vec4 t1 = sampleWater(uv1);
          vec4 t2 = sampleWater(uv2);
          float shimmer = pow(max(0.0, sin(vWorld.x * 1.6 + uTime * 2.2) * cos(vWorld.z * 1.4 - uTime * 1.7)), 4.0);
          vec3 waterCol = mix(t1.rgb, t2.rgb, 0.38) * vec3(0.82, 0.96, 1.08);
          waterCol = mix(waterCol, vec3(0.82, 0.95, 1.0), shimmer * 0.35);

          float dist = length(vWorld.xz - cameraPosition.xz);
          float f = smoothstep(uFogStart, uFogEnd, dist);
          vec3 viewDir = normalize(cameraPosition - vWorld);
          float fresnel = pow(1.0 - max(0.0, abs(viewDir.y)), 2.5);
          waterCol = mix(waterCol, vec3(0.62, 0.84, 0.98), fresnel * 0.28);

          vec3 finalCol = mix(waterCol * vColor, uFogColor, f);
          float alpha = mix(0.62 + fresnel * 0.2 + shimmer * 0.08, 1.0, f);
          gl_FragColor = vec4(finalCol, alpha);
        }
      `,
    });

    this.lava = new THREE.ShaderMaterial({
      uniforms: {
        uTiles: { value: this.tilesTexture },
        uFogColor: { value: NETHER_HORIZON.clone() },
        uFogStart: { value: 36.0 },
        uFogEnd: { value: 60.0 },
        uTime: { value: 0.0 },
      },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uTiles;
        uniform vec3 uFogColor;
        uniform float uFogStart;
        uniform float uFogEnd;
        uniform float uTime;

        varying vec3 vWorld;

        void main() {
          vec2 uv = fract(vWorld.xz * 0.5 + vec2(uTime * 0.025, uTime * 0.015));
          float u = (22.0 + clamp(uv.x, 0.006, 0.994)) / ${tileCountFloat};
          float v = clamp(uv.y, 0.006, 0.994);
          vec4 t = texture2D(uTiles, vec2(u, v));
          float pulse = 0.88 + 0.22 * sin(uTime * 2.4 + vWorld.x * 0.8 + vWorld.z * 0.7);
          float f = smoothstep(uFogStart, uFogEnd, length(vWorld.xz - cameraPosition.xz));
          gl_FragColor = vec4(mix(t.rgb * pulse, uFogColor, f), 1.0);
        }
      `,
    });

    const cloudNoiseTex = this.buildCloudNoiseTexture();
    this.cloudsMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uNoise: { value: cloudNoiseTex },
        uTime: { value: 0.0 },
        uCloudTop: { value: new THREE.Color(1.0, 1.0, 1.0) },
        uCloudShadow: { value: new THREE.Color(0.84, 0.89, 0.96) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uTime;
        uniform vec3 uCloudTop;
        uniform vec3 uCloudShadow;

        varying vec3 vWorld;

        void main() {
          vec2 drift = vWorld.xz + vec2(uTime * 1.45, uTime * 0.35);
          vec2 cellMain = floor(drift / 10.0);
          vec2 cellSub = floor((drift + vec2(30.0, 14.0)) / 6.0);
          float n1 = texture2D(uNoise, (cellMain + 0.5) / 128.0).r;
          float n2 = texture2D(uNoise, (cellSub + 0.5) / 128.0).r;
          float mask = max(step(0.57, n1), step(0.68, n2) * 0.8);

          vec2 local = fract(drift / 10.0);
          float shade = smoothstep(0.0, 0.35, local.y);
          vec3 col = mix(uCloudShadow, uCloudTop, 0.45 + 0.55 * shade);

          float dist = length(vWorld.xz - cameraPosition.xz);
          float fade = 1.0 - smoothstep(115.0, 225.0, dist);
          gl_FragColor = vec4(col, mask * 0.84 * fade);
        }
      `,
    });

    this.skyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: new THREE.Color(0.32, 0.56, 0.94) },
        uHorizon: { value: OVERWORLD_HORIZON.clone() },
        uBottom: { value: OVERWORLD_HORIZON.clone() },
      },
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uHorizon;
        uniform vec3 uBottom;
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          vec3 col = y >= 0.0
            ? mix(uHorizon, uTop, pow(clamp(y, 0.0, 1.0), 0.55))
            : mix(uHorizon, uBottom, pow(clamp(-y, 0.0, 1.0), 0.6));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }

  private buildCloudNoiseTexture(): THREE.DataTexture {
    const size = 128;
    const noise = new SimplexFbmNoise(4242, 0.085, 2);
    const data = new Uint8Array(size * size * 4);
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        // Blend wrapped samples for seamless tiling
        const a = (x / size) * Math.PI * 2;
        const b = (z / size) * Math.PI * 2;
        const n = noise.getNoise2D(Math.cos(a) * 14 + 30, Math.sin(a) * 14 + Math.cos(b) * 14 + 30);
        const v = Math.max(0, Math.min(255, Math.round((n * 0.5 + 0.5) * 255)));
        const idx = (z * size + x) * 4;
        data[idx] = v;
        data[idx + 1] = v;
        data[idx + 2] = v;
        data[idx + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  updateTime(elapsed: number): void {
    this.water.uniforms.uTime.value = elapsed;
    this.lava.uniforms.uTime.value = elapsed;
    this.cloudsMaterial.uniforms.uTime.value = elapsed;
  }

  setViewDistance(chunks: number): void {
    const end = chunks * 16.0 - 4.0;
    const start = end * 0.60;
    for (const m of [this.solid, this.water, this.lava]) {
      m.uniforms.uFogStart.value = start;
      m.uniforms.uFogEnd.value = end;
    }
  }

  setDimension(dim: number, scene?: THREE.Scene): void {
    const fogCol = dim === 1 ? NETHER_HORIZON : OVERWORLD_HORIZON;
    for (const m of [this.solid, this.water, this.lava]) {
      m.uniforms.uFogColor.value.copy(fogCol);
    }
    if (dim === 1) {
      this.skyMaterial.uniforms.uTop.value.setRGB(0.24, 0.05, 0.04);
      this.skyMaterial.uniforms.uHorizon.value.copy(NETHER_HORIZON);
      this.skyMaterial.uniforms.uBottom.value.setRGB(0.16, 0.03, 0.02);
    } else {
      this.skyMaterial.uniforms.uTop.value.setRGB(0.32, 0.56, 0.94);
      this.skyMaterial.uniforms.uHorizon.value.copy(OVERWORLD_HORIZON);
      this.skyMaterial.uniforms.uBottom.value.copy(OVERWORLD_HORIZON);
    }
    if (scene) {
      scene.background = fogCol.clone();
      scene.fog = new THREE.Fog(fogCol.getHex(), 30, 68);
    }
  }

  makeSkyDome(): THREE.Mesh {
    const geo = new THREE.SphereGeometry(280, 24, 16);
    const mesh = new THREE.Mesh(geo, this.skyMaterial);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    return mesh;
  }

  makeClouds(): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(480, 480);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, this.cloudsMaterial);
    mesh.position.y = 96;
    mesh.renderOrder = 2;
    return mesh;
  }

  dispose(): void {
    this.tilesTexture.dispose();
    this.solid.dispose();
    this.water.dispose();
    this.lava.dispose();
    this.cloudsMaterial.uniforms.uNoise.value.dispose();
    this.cloudsMaterial.dispose();
    this.skyMaterial.dispose();
  }
}
