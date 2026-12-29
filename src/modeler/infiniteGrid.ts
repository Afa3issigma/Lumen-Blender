import { Color, Mesh, PlaneGeometry, ShaderMaterial } from "three";

// One screen quad covers any camera footprint. Reconstruct the ground point
// per pixel so panning never moves the snap lattice or its origin axes.
export function createInfiniteGrid() {
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      spacing: { value: 0.25 },
      lineColor: { value: new Color(0x626262) },
      axisColor: { value: new Color(0xc46a1a) },
    },
    vertexShader: `
      varying vec3 origin, ray;
      varying vec2 depthTerms;
      void main() {
        vec2 xy = (position.xy + projectionMatrix[2].xy - projectionMatrix[3].xy)
          / vec2(projectionMatrix[0].x, projectionMatrix[1].y);
        mat3 toWorld = transpose(mat3(viewMatrix));
        origin = cameraPosition + toWorld * vec3(isOrthographic ? xy : vec2(0.), 0.);
        ray = toWorld * vec3(isOrthographic ? vec2(0.) : xy, -1.);
        depthTerms = vec2(projectionMatrix[2].z, projectionMatrix[3].z);
        gl_Position = vec4(position.xy, 0., 1.);
      }`,
    fragmentShader: `
      uniform float spacing;
      uniform vec3 lineColor, axisColor;
      varying vec3 origin, ray;
      varying vec2 depthTerms;

      float coverage(vec2 distancePx) {
        return 1. - smoothstep(0., 1.05, min(distancePx.x, distancePx.y));
      }
      float lines(vec2 point, vec2 pixel, float stepSize) {
        vec2 nearest = abs(fract(point / stepSize + .5) - .5) * stepSize;
        return coverage(nearest / pixel);
      }
      void main() {
        float t = -origin.y / (abs(ray.y) < 1e-7 ? 1e-7 : ray.y);
        vec2 p = origin.xz + t * ray.xz;
        vec2 pixel = max(fwidth(p), vec2(1e-8));
        if (t <= 0. || abs(ray.y) < 1e-7) discard;

        // Fade between powers of five before lines become subpixel.
        float level = max(0., log(8. * max(pixel.x, pixel.y) / spacing) / log(5.));
        float stepSize = spacing * pow(5., floor(level));
        float fade = smoothstep(0., 1., fract(level));
        float minor = lines(p, pixel, stepSize);
        float major = lines(p, pixel, stepSize * 5.);
        float coarse = lines(p, pixel, stepSize * 25.);
        float opacity = max(max(.36 * (1. - fade) * minor, mix(.64, .36, fade) * major), .64 * coarse);
        float axis = coverage(abs(p) / pixel);
        float horizon = smoothstep(.001, .075, abs(normalize(ray).y));
        gl_FragColor = vec4(mix(lineColor, axisColor, axis), max(opacity, axis) * horizon);
        if (gl_FragColor.a < .002) discard;
        // Use the ground's true depth for occlusion, including beyond the
        // scene camera's far clip where only the background should show grid.
        float z = (depthTerms.y - t * depthTerms.x) / (isOrthographic ? 1. : t);
        if (z < -1.) discard;
        gl_FragDepth = min(1., .5 * z + .5);
        #include <colorspace_fragment>
      }`,
  });
  const grid = new Mesh(new PlaneGeometry(2, 2), material);
  grid.frustumCulled = false;
  grid.renderOrder = -1;
  grid.raycast = () => {};
  return grid;
}
