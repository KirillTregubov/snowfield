import { FLAKE_FLOATS, MAX_SIZE, MIN_SIZE, SHAPES, type SnowModel } from "./model.ts";
import { BORDER, COLUMNS, createSprites, OVERSAMPLE, type Sprites } from "./sprites.ts";

/** Draws a `SnowModel` to a canvas. */
export interface Renderer {
  /**
   * `width` and `height` are the canvas size in device px. If that's more than
   * the graphics card allows, it draws fewer.
   */
  resize(width: number, height: number, dpr: number): void;
  /** Whether it can draw yet. Throws if it never will. */
  isReady(): boolean;
  /** Does nothing until it's ready. */
  draw(model: SnowModel): void;
  destroy(): void;
}

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

/**
 * The flakes are uploaded once. After that the vertex shader works out every
 * position from the clock, so a frame costs a few uniforms and one draw call.
 */
const vertexShader = `#version 300 es
precision highp float;
layout(location = 0) in vec4 a; // x, y, fall, drift
layout(location = 1) in vec4 b; // sway amplitude, frequency, phase, spin
layout(location = 2) in vec4 c; // angle, size, opacity, shape
layout(location = 3) in vec2 d; // fall and drift that the ranges add
uniform vec4 clock; // fall, drift, sway, spin
uniform vec2 ranges; // clocks for fall and drift
uniform vec3 world; // width, height, margin
uniform vec3 view; // width, height, dpr
uniform vec3 look; // sway, opacity, cell
uniform vec4 sizes; // smallest and largest flake, smallest sprite, step
uniform vec2 tile;
out vec2 uv;
out float alpha;
const float TURN = 6.283185307179586;

void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) - 0.5;
  float drift = a.w * clock.y + d.y * ranges.y;
  float fall = a.z * clock.x + d.x * ranges.x;
  vec2 position = mod(a.xy + vec2(drift, fall), world.xy) - world.z;
  // Only the fraction of a turn matters. Dropping the rest keeps precision.
  float phase = TURN * fract(b.y * clock.z + b.z);
  position.x += b.x * look.x * (sin(phase) + 0.35 * sin(phase * 2.0 + 1.7));
  float angle = TURN * fract(b.w * clock.w + c.x);

  // Still above the sky. See writeFlake in model.ts.
  bool waiting = a.y + fall < tile.y;

  float size = mix(sizes.x, sizes.y, (c.y - ${MIN_SIZE}.0) / ${MAX_SIZE - MIN_SIZE}.0);
  float column = clamp(floor(log(size / sizes.z) / sizes.w + 0.5), 0.0, ${COLUMNS - 1}.0);
  // Only the part of the cell with the sprite, as small ones leave most empty.
  float sprite = sizes.z * exp(sizes.w * column);
  float texels = sprite * ${OVERSAMPLE}.0 + ${BORDER}.0;
  float quad = texels * size / sprite / ${OVERSAMPLE}.0;
  float s = sin(angle), k = cos(angle);
  vec2 pixel = (position + tile) * view.z + mat2(k, s, -s, k) * corner * quad;
  gl_Position = vec4(pixel / (view.xy * view.z) * vec2(2, -2) + vec2(-1, 1), 0, 1);

  uv = (vec2(column, c.w) + corner * texels / look.z + 0.5) / vec2(${COLUMNS}, ${SHAPES});
  alpha = waiting ? 0.0 : min(c.z * look.y, 1.0);
}`;

const fragmentShader = `#version 300 es
precision mediump float;
uniform sampler2D atlas;
in vec2 uv;
in float alpha;
out vec4 color;
void main() {
  color = texture(atlas, uv) * alpha; // premultiplied
}`;

function getContext(canvas: HTMLCanvasElement | OffscreenCanvas) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  }) as WebGL2RenderingContext | null;
  if (!gl) throw new Error("WebGL2 is not available");
  return gl;
}

/** Premultiplied, smoothed and without mipmaps: sprites are already to size. */
function uploadSprites(gl: WebGL2RenderingContext, sprites: Sprites) {
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sprites.canvas);
  for (const [name, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ] as const) {
    gl.texParameteri(gl.TEXTURE_2D, name, value);
  }
}

/** Waits for the shaders to compile, unless `isCompiled` can tell when they have. */
export function createRenderer(
  canvas: AnyCanvas,
  isCompiled: (gl: WebGL2RenderingContext, program: WebGLProgram) => boolean = () => true,
): Renderer {
  const gl = getContext(canvas);
  let compiled: boolean;
  let program: WebGLProgram;
  let flakeBuffer: WebGLBuffer;
  let uniform: (name: string) => WebGLUniformLocation | null;
  let sprites: Sprites;
  let spriteKey = "";
  let uploaded = -1;
  let dpr = 1;

  const setup = () => {
    compiled = false;
    // For `isCompiled`. Turned on any later, an iPhone still holds up the page.
    gl.getExtension("KHR_parallel_shader_compile");
    program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertexShader],
      [gl.FRAGMENT_SHADER, fragmentShader],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
  };

  // Reading `LINK_STATUS` blocks until the shaders have compiled.
  const finish = () => {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const logs = gl.getAttachedShaders(program)?.map((s) => gl.getShaderInfoLog(s));
      throw new Error(`Snow shader failed: ${logs?.join("\n")}`);
    }
    const locations = new Map<string, WebGLUniformLocation | null>();
    uniform = (name) => {
      if (!locations.has(name)) {
        locations.set(name, gl.getUniformLocation(program, name));
      }
      return locations.get(name)!;
    };
    gl.useProgram(program);
    flakeBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, flakeBuffer);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, i < 3 ? 4 : 2, gl.FLOAT, false, FLAKE_FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    spriteKey = "";
    uploaded = -1;
    compiled = true;
  };

  const isReady = () => {
    // A lost context reports that compiling is done, but the result is gone.
    if (gl.isContextLost()) return false;
    if (!compiled && isCompiled(gl, program)) finish();
    return compiled;
  };
  setup();

  // Phones drop the context to reclaim memory. Rebuild when it comes back.
  const onLost = (event: Event) => event.preventDefault();
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", setup);

  return {
    resize(width, height, ratio) {
      dpr = ratio;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      // Past its limits the browser draws fewer pixels, often only on the long
      // side, and stretches them. Use fewer on both, so flakes keep their shape.
      const fits = Math.min(gl.drawingBufferWidth / width, gl.drawingBufferHeight / height);
      // It's 0 while the context is lost.
      if (fits > 0 && fits < 1) {
        dpr *= fits;
        canvas.width = Math.round(width * fits);
        canvas.height = Math.round(height * fits);
      }
    },
    isReady,
    draw(model: SnowModel) {
      if (!isReady()) return;
      const { settings, world } = model;
      const { shape, color, size } = settings;
      const key = [shape, color, size, dpr].join();
      if (key !== spriteKey) {
        sprites = createSprites(settings, dpr);
        uploadSprites(gl, sprites);
        spriteKey = key;
      }
      if (uploaded !== model.version) {
        gl.bindBuffer(gl.ARRAY_BUFFER, flakeBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, model.flakes, gl.STATIC_DRAW);
        uploaded = model.version;
      }

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const { fall, drift, sway, spin } = model;
      gl.uniform4f(uniform("clock"), fall, drift, sway, spin);
      gl.uniform2f(uniform("ranges"), model.fallRange, model.driftRange);
      gl.uniform3f(uniform("world"), world.width, world.height, model.margin);
      gl.uniform3f(uniform("view"), canvas.width / dpr, canvas.height / dpr, dpr);
      gl.uniform3f(uniform("look"), settings.sway, settings.opacity, sprites.cell);
      gl.uniform4f(
        uniform("sizes"),
        MIN_SIZE * size[0] * dpr,
        MAX_SIZE * size[1] * dpr,
        sprites.smallest,
        sprites.step,
      );
      for (const [x, y] of model.tiles) {
        gl.uniform2f(uniform("tile"), x, y);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, model.drawCount);
      }
    },
    destroy() {
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", setup);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
