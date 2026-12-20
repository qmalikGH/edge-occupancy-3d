/**
 * Warm air coming in from outside: calm, silky bands that cross the facade, one per storey. The more air, the more storeys have one: three for
 * half of the usual air, six for the usual amount, nine with open windows. Everything else about them is the same in both halves.
 */
import * as THREE from 'three';

/** The storeys with a band: the first three always, the next three with the usual amount, the last three with open windows. */
export const AIR_LEVELS = [4, 8, 12, 2, 6, 10, 3, 7, 11] as const;
/** Metres: outside and inside of the wall, across, above the floor. */
export const BAND = { out: 34, in: 13, width: 5.6, above: 2.9 };

/** On one floor: of three places along the walls, as many have a band as there is air (one, two or three). */
export const spotsAt = (amount: number): number[] => [0, 1, 2].map((i) => Math.max(0, Math.min(1, amount * 2 - i)));

/**
 * Where the bands of a facade come in, counted in windows from its first one (2.5: the middle of the third): one about every 7.5 m, but at least
 * three, so that one, two or three of three can be told apart; a facade of one or two windows gets them closer together.
 */
export const placesOfAir = (windows: number, width: number): number[] => {
  const n = windows < 3 ? 3 : Math.max(3, Math.round((windows * width) / 7.5));
  return Array.from({ length: n }, (_, i) => ((i + 0.5) * windows) / n).map((x) => (windows < 3 ? x : Math.floor(x) + 0.5));
};

/** How much of the band of each of AIR_LEVELS is there (0 … 1) at an amount of air (1: the usual one). */
export const bandsAt = (amount: number): number[] => AIR_LEVELS.map((_, i) => Math.max(0, Math.min(1, amount * 2 - Math.floor(i / 3))));

/** A strip of unit size, bent a little to the side while it is still outside. x: across, −z: the way in, from 1 to 0 of its length. */
export function bandGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 8, 28);
  const p = g.getAttribute('position'), uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const way = uv.getY(i); // 0 outside … 1 inside
    p.setXYZ(i, p.getX(i) + 1.1 * (1 - way) ** 2, 0, 0.5 - way);
  }
  return g;
}

/**
 * Warm like the evening sun, deepest where the band crosses the facade. Three fine streamlines swing gently together, light runs along
 * them towards the inside, and one open arrowhead just before the facade tells the direction in a still picture, too.
 */
export function bandMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      /** Metres the light has run. */
      run: { value: 0 },
      size: { value: new THREE.Vector2(BAND.width, BAND.out + BAND.in) }, wall: { value: BAND.out },
      outer: { value: new THREE.Color('#ffb057') }, deep: { value: new THREE.Color('#e8740f') }, line: { value: new THREE.Color('#fff6e4') },
    },
    vertexShader: `
      attribute float there;
      varying vec2 vUv;
      varying float vThere;
      void main() {
        vUv = uv;
        vThere = there;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform float run, wall;
      uniform vec2 size;
      uniform vec3 outer, deep, line;
      varying vec2 vUv;
      varying float vThere;
      // Everything in metres: m along the band from outside to inside, s to the side of its middle.
      float stroke(float d, float thick, float px) { return 1.0 - smoothstep(thick, thick + px * 1.5, d); }
      void main() {
        float m = vUv.y * size.y, px = fwidth(vUv.x) * size.x + 0.001;
        float s = (vUv.x - 0.5) * size.x - 0.4 * sin(m * 0.34 - run * 0.12) * (1.0 - smoothstep(wall - 8.0, wall, m));
        float fade = smoothstep(0.0, 12.0, m) * (1.0 - smoothstep(wall + 1.0, size.y, m));
        float body = 0.82 * (1.0 - smoothstep(size.x * 0.24, size.x * 0.43, abs(s)));
        float tip = wall - 2.0, lines = 0.0;
        for (int i = -1; i <= 1; i++) {
          float light = smoothstep(7.0, 12.0, mod(m - run + float(i) * 4.0, 12.0)); // a soft head of 5 m every 12 m
          float ends = i == 0 ? 1.0 : 1.0 - smoothstep(tip - 4.5, tip - 3.5, m); // the outer two run into the arrowhead
          lines = max(lines, stroke(abs(s - float(i) * 1.05), 0.07, px) * (0.3 + 0.7 * light) * ends);
        }
        float back = tip - m; // metres behind the tip
        float head = stroke(abs(abs(s) - back * 0.4) * 0.93, 0.13, px) * step(0.0, back) * (1.0 - smoothstep(3.4, 3.8, back));
        lines = max(lines, head);
        vec3 colour = mix(mix(outer, deep, smoothstep(wall * 0.25, wall, m)), line, lines * 0.92);
        float alpha = max(body, lines * 0.92) * fade * 0.95 * vThere;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(colour, alpha);
      }`,
  });
}
