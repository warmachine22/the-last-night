import * as THREE from 'three';
import { clamp } from './world.js';

export function beamTexture(headlight = false) {
  const size = headlight ? 64 : 256;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = ((x + .5) / size - .5) * 2;
      const v = ((y + .5) / size - .5) * 2;
      const index = (y * size + x) * 4;
      const radius = Math.hypot(u, v * (headlight ? 2.45 : 1));
      if (headlight) {
        const power = THREE.MathUtils.smoothstep(1 - radius, 0, .55) * (.44 + .56 * Math.exp(-radius * radius * 5.5));
        pixels.fill(Math.round(power * 255), index, index + 3);
      } else {
        // A slightly off-centre reflector. Keep the bright core small,
        // with a wider warm spill and a smooth fade at the housing edge.
        const theta = Math.atan2(v, u);
        const r = radius * (1 + .016 * Math.sin(5 * theta) + .009 * Math.sin(13 * theta));
        const core = Math.exp(-((u - .019) ** 2 + (v + .028) ** 2) * 13);
        const spill = Math.exp(-r * r * 2.7) * (1 + .035 * Math.sin(theta * 9 + 4 * r));
        const edge = 1 - THREE.MathUtils.smoothstep(r, .58, 1);
        pixels[index] = Math.round(255 * edge * (.65 * core + .33 * spill));
        pixels[index+1] = Math.round(255 * edge * (.70 * core + .28 * spill));
        pixels[index+2] = Math.round(255 * edge * (.75 * core + .20 * spill));
      }
      pixels[index + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Illuminate individual particles in the air without stacking translucent
// discs in front of the eyes when the viewer looks along the beam.
export function beamAir() {
  // A wrapping field of world-space motes. Only the tiny fraction in the
  // cone rasterise, and they stay put when the player sweeps the lamp.
  const geometry = new THREE.BufferGeometry();
  const seeds = new Float32Array(1200 * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random() * 4;
  geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const uniforms = {
    origin: { value: new THREE.Vector3() },
    direction: { value: new THREE.Vector3() },
    power: { value: 1 },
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
      uniform float angle, reach, time, power;
      varying float light;
      void main() {
        vec3 drift = vec3(.05*sin(position.z+time*.57), -.036*time, .03*cos(position.y+time));
        vec3 delta = mod(position+drift-origin+2.,4.)-2.;
        float d = max(length(delta),.001);
        light = power * smoothstep(angle,1.,dot(direction,delta)/d)
          * smoothstep(.16,.48,d) * (1.-smoothstep(.56*reach,reach,d));
        gl_PointSize = clamp(2.6/d,1.,4.);
        gl_Position = light>.008 ? projectionMatrix*viewMatrix*vec4(origin+delta,1.) : vec4(2.,2.,2.,1.);
      }`,
      fragmentShader: `
      varying float light;
      void main(){
        gl_FragColor = vec4(.82,.84,.78,light*.30*(1.-smoothstep(.04,.50,length(gl_PointCoord-.5))));
      }`,
    }),
  );
  dust.frustumCulled = false;
  return {
    dust,
    update(beam, time) {
      dust.visible = !!beam;
      if (!beam) return;
      const range = Math.min(1.95, beam.range);
      uniforms.origin.value.copy(beam.origin);
      uniforms.direction.value.copy(beam.ray).normalize();
      uniforms.power.value = beam.power;
      uniforms.angle.value = Math.cos(beam.angle);
      uniforms.reach.value = range;
      uniforms.time.value = time;
    },
  };
}
