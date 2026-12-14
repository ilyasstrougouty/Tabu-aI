// The vertices stay on the GPU. Only the projection and pixel width of
// the grid change as the camera moves. The DOM and the lines use the same
// orthographic basis, so markers stay glued to the surface at every angle.
const vertex = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 surfaceColor;
layout(location = 2) in vec3 wireColor;
layout(location = 3) in vec2 grid;
uniform mat4 camera;
out vec3 surface;
out vec3 wire;
out vec2 cell;
void main() {
  cell = grid;
  surface = surfaceColor;
  wire = wireColor;
  gl_Position = camera * vec4(position, 1.);
}`

const fragment = `#version 300 es
precision highp float;
in vec3 surface;
in vec3 wire;
in vec2 cell;
uniform float pixelScale;
out vec4 color;
void main() {
  // Use the projected line spacing (in pixels) to antialias both grid axes
  // independently. At grazing angles blend toward their mean coverage to
  // suppress shimmer instead of resolving individual subpixel wires.
  vec2 dx = dFdx(cell);
  vec2 dy = dFdy(cell);
  vec2 spacing = inversesqrt(max(dx * dx + dy * dy, vec2(1e-9)));
  vec2 distancePx = abs(fract(cell + .5) - .5) * spacing;
  float radius = .4 * pixelScale;
  vec2 ink = 1. - smoothstep(vec2(radius - .9), vec2(radius + .9), distancePx);
  vec2 filtered = mix(vec2(.33), ink, smoothstep(vec2(1.75), vec2(4.25), spacing));
  float coverage = max(filtered.x, filtered.y);
  color = vec4(mix(surface, wire, coverage), 1.);
}`

function shader(gl, type, source) {
  const s = gl.createShader(type)
  gl.shaderSource(s, source)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s)
    gl.deleteShader(s)
    throw Error(log)
  }
  return s
}

export function createTerrainGL(canvas, terrain, palettes, cols, rows, aspect) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, depth: true })
  if (!gl) return null
  const program = gl.createProgram()
  for (const [type, code] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const s = shader(gl, type, code)
    gl.attachShader(program, s)
    gl.deleteShader(s)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const error = gl.getProgramInfoLog(program)
    gl.deleteProgram(program)
    throw Error(error)
  }
  gl.useProgram(program)
  const projection = gl.getUniformLocation(program, 'camera')
  const pixelScale = gl.getUniformLocation(program, 'pixelScale')
  const vertices = new Float32Array(terrain.length * 11)
  const faces = new Uint16Array(rows * cols * 6)
  terrain.forEach(({ x, z, h, value }, k) => {
    const i = Math.round(value * 255)
    const at = 11 * k
    vertices[at] = x
    vertices[at + 1] = z
    vertices[at + 2] = h
    for (let c = 0; c < 3; c++) {
      vertices[at + 3 + c] = palettes[0][i][c] / 255
      vertices[at + 6 + c] = palettes[1][i][c] / 255
    }
    vertices[at + 9] = ((x + 1) * cols) / 4
    vertices[at + 10] = ((z + 1) * rows) / 4
  })
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i,
        b = a + cols + 1
      faces.set([a, a + 1, b, b, b + 1, a + 1], (j * cols + i) * 6)
    }
  const vbo = gl.createBuffer(),
    ibo = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, faces, gl.STATIC_DRAW)
  for (let i = 0; i < 4; i++) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, i === 3 ? 2 : 3, gl.FLOAT, false, 44, 12 * i)
  }
  gl.enable(gl.DEPTH_TEST)
  gl.clearColor(0, 0, 0, 0)
  return {
    draw({ project, sx, cx, sy, cy }, w, h, ratio) {
      const width = Math.round(w * ratio),
        height = Math.round(h * ratio)
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      gl.viewport(0, 0, width, height)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      const origin = project(0, 0, 0)
      const axis = (p, depth) => [
        (2 * (p.x - origin.x)) / w,
        (-2 * (p.y - origin.y)) / h,
        -depth / 3,
        0,
      ]
      gl.uniformMatrix4fv(projection, false, [
        ...axis(project(1, 0, 0), sx * aspect * cy),
        ...axis(project(0, 1, 0), cx * cy),
        ...axis(project(0, 0, 1), 0.95 * sy),
        (2 * origin.x) / w - 1,
        1 - (2 * origin.y) / h,
        0,
        1,
      ])
      gl.uniform1f(pixelScale, ratio)
      gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_SHORT, 0)
    },
    dispose() {
      gl.deleteBuffer(vbo)
      gl.deleteBuffer(ibo)
      gl.deleteProgram(program)
    },
  }
}
