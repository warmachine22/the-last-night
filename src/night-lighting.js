import * as THREE from 'three';
import { clamp } from './world.js';

export function beamTexture(headlight = false) {
  const size = 64,
    pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2 - 1,
        v = ((y + 0.5) / size) * 2 - 1;
      const radius = Math.hypot(u, v * (headlight ? 2.45 : 1));
      const falloff = clamp((1 - radius) / 0.55, 0, 1);
      const power = falloff * falloff * (3 - 2 * falloff) * (0.44 + 0.56 * Math.exp(-radius * radius * 5.5));
      const index = (y * size + x) * 4;
      pixels[index] = pixels[index + 1] = pixels[index + 2] = Math.round(power * 255);
      pixels[index + 3] = 255;
    }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// A short, faint shaft makes a working lamp visible in empty space. Depth
// testing clips each slice against nearby walls, hands and approaching faces.
export function beamAir(map) {
  const slices = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({
      map,
      color: 0xb7c2ba,
      toneMapped: false,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.017,
    }),
    6,
  );
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < slices.count; i++) {
    const z = (i + 0.5) / slices.count;
    slices.setMatrixAt(i, matrix.makeScale(z, z, 1).setPosition(0, 0, -z));
  }
  const forward = new THREE.Vector3(0, 0, -1);
  const ray = new THREE.Vector3();

  // A wrapping field of world-space motes. Only the tiny fraction in the
  // cone rasterise, and they stay put when the player sweeps the lamp.
  const geometry = new THREE.BufferGeometry();
  const seeds = new Float32Array(1200 * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random() * 4;
  geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const uniforms = {
    origin: { value: slices.position },
    direction: { value: ray },
    angle: { value: 0 },
    reach: { value: 0 },
    time: { value: 0 },
  };
  const dust = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
      vertexShader: `
      uniform vec3 origin, direction;
      uniform float angle, reach, time;
      varying float light;
      void main() {
        vec3 drift = vec3(.05*sin(position.z+time*.57), -.036*time, .03*cos(position.y+time));
        vec3 delta = mod(position+drift-origin+2.,4.)-2.;
        float d = max(length(delta),.001);
        light = smoothstep(angle,1.,dot(direction,delta)/d)
          * smoothstep(.16,.48,d) * (1.-smoothstep(.56*reach,reach,d));
        gl_PointSize = clamp(2.6/d,1.,4.);
        gl_Position = light>.008 ? projectionMatrix*viewMatrix*vec4(origin+delta,1.) : vec4(2.,2.,2.,1.);
      }`,
      fragmentShader: `
      varying float light;
      void main(){
        gl_FragColor = vec4(.82,.84,.78,light*.47*(1.-smoothstep(.04,.50,length(gl_PointCoord-.5))));
      }`,
    }),
  );
  dust.frustumCulled = false;
  return {
    slices,
    dust,
    update(beam, time) {
      slices.visible = dust.visible = !!beam;
      if (!beam) return;
      const range = Math.min(1.95, beam.range);
      const spread = range * Math.tan(beam.angle);
      slices.position.copy(beam.origin);
      slices.quaternion.setFromUnitVectors(forward, ray.copy(beam.ray).normalize());
      slices.scale.set(spread, spread, range);
      uniforms.angle.value = Math.cos(beam.angle);
      uniforms.reach.value = range;
      uniforms.time.value = time;
    },
  };
}
