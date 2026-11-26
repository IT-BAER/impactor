// GLSL ES 3.00 port of src/ocean/cpu/solver.ts; keep both in step when changing the scheme.

export const vertexShader = /* glsl */ `
in vec3 position;
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const common = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;

// Cell state: r eta, g max eta, b arrival time (-1 = not reached), a wet flag (static). Texel (i, j) = cell (col i, row j).
uniform sampler2D uCell;
// Fluxes: r M at the west face of cell i (i = 0..W), g N at the north face of row j (j = 0..H).
uniform sampler2D uFlux;
// r still-water depth, g wet flag, b arrival scale (display factor; the arrival test uses |eta| times it).
uniform sampler2D uStatic;
// Texel (j, 0): r cos(lat) cell row j, g cos(lat) north face j, b Coriolis f cell, a f face.
uniform sampler2D uRow;
uniform int uW;
uniform int uH;
uniform bool uPeriodic;
uniform bool uNonlinear;
uniform float uDt;
uniform float uRadius;
uniform float uDLon;
uniform float uDLat;
uniform float uG;
uniform float uDry;
uniform float uN2;
uniform float uThreshold;
uniform float uTime;

out vec4 outColor;

// GLSL ES leaves % undefined for negative operands; offsets are at most one width.
int col(int i) {
  if (uPeriodic) return i < 0 ? i + uW : (i >= uW ? i - uW : i);
  return (i < 0 || i >= uW) ? -1 : i;
}
float etaAt(int i, int j) { return texelFetch(uCell, ivec2(i, j), 0).r; }
float depthAt(int i, int j) { return texelFetch(uStatic, ivec2(i, j), 0).r; }
bool wetAt(int i, int j) { return texelFetch(uStatic, ivec2(i, j), 0).g > 0.5; }
vec4 rowAt(int j) { return texelFetch(uRow, ivec2(j, 0), 0); }
float mRaw(int fi, int j) { return texelFetch(uFlux, ivec2(fi, j), 0).r; }
float nRaw(int i, int j) { return texelFetch(uFlux, ivec2(i, j), 0).g; }
`

export const copyFragment = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D uSource;
out vec4 outColor;
void main() {
  outColor = texelFetch(uSource, ivec2(gl_FragCoord.xy), 0);
}
`

// Display copy with the amplitude calibration: eta and max eta times the per-cell factor (r of uScale).
export const scaleFragment = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D uSource;
uniform sampler2D uScale;
out vec4 outColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(uSource, p, 0);
  float s = texelFetch(uScale, p, 0).r;
  outColor = vec4(c.r * s, c.g * s, c.b, c.a);
}
`

export const massFragment = /* glsl */ `${common}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int i = p.x;
  int j = p.y;
  vec4 c = texelFetch(uCell, p, 0);
  if (!wetAt(i, j)) { outColor = c; return; }
  vec4 r0 = rowAt(j);
  float cfS = rowAt(j + 1).g;
  float div = (mRaw(i + 1, j) - mRaw(i, j)) / uDLon + (nRaw(i, j) * r0.g - nRaw(i, j + 1) * cfS) / uDLat;
  float prev = c.r;
  float next = prev - uDt * div / (uRadius * r0.r);
  float maxEta = max(c.g, next);
  float arrival = c.b;
  float s = texelFetch(uStatic, p, 0).b;
  if (arrival < 0.0 && abs(next) * s > uThreshold) {
    float a0 = abs(prev) * s;
    float frac = clamp((uThreshold - a0) / (abs(next) * s - a0), 0.0, 1.0);
    arrival = uTime + uDt * frac;
  }
  outColor = vec4(next, maxEta, arrival, 1.0);
}
`

export const momentumFragment = /* glsl */ `${common}
float mFlux(int i, int j) { return mRaw(uPeriodic ? col(i) : i, j); }

float mFaceDepth(int i, int j) {
  if (j < 0 || j >= uH) return 0.0;
  int iL = col(i - 1);
  int iR = col(i);
  if (iL < 0 || iR < 0) return 0.0;
  if (!wetAt(iL, j) || !wetAt(iR, j)) return 0.0;
  float d = 0.5 * (depthAt(iL, j) + etaAt(iL, j) + depthAt(iR, j) + etaAt(iR, j));
  return d > uDry ? d : 0.0;
}

float nFaceDepth(int i, int j) {
  if (j <= 0 || j >= uH || i < 0 || i >= uW) return 0.0;
  if (!wetAt(i, j - 1) || !wetAt(i, j)) return 0.0;
  float d = 0.5 * (depthAt(i, j - 1) + etaAt(i, j - 1) + depthAt(i, j) + etaAt(i, j));
  return d > uDry ? d : 0.0;
}

float nAtM(int i, int j) {
  int iL = col(i - 1);
  int iR = col(i);
  if (iL < 0 || iR < 0) return 0.0;
  return 0.25 * (nRaw(iL, j) + nRaw(iR, j) + nRaw(iL, j + 1) + nRaw(iR, j + 1));
}

float mAtN(int i, int j) {
  return 0.25 * (mRaw(i, j - 1) + mRaw(i + 1, j - 1) + mRaw(i, j) + mRaw(i + 1, j));
}

float qM(int fi, int j) {
  float df = mFaceDepth(fi, j);
  if (df == 0.0) return 0.0;
  float m = mFlux(fi, j);
  return m * m / df;
}

float sM(int i, int row) {
  float df = mFaceDepth(i, row);
  return df == 0.0 ? 0.0 : mFlux(i, row) * nAtM(i, row) / df;
}

float pN(int ci, int j) {
  int c = col(ci);
  if (c < 0) return 0.0;
  float df = nFaceDepth(c, j);
  return df == 0.0 ? 0.0 : mAtN(c, j) * nRaw(c, j) / df;
}

float tN(int i, int row) {
  float df = nFaceDepth(i, row);
  if (df == 0.0) return 0.0;
  float n = nRaw(i, row);
  return n * n / df;
}

// Single exit per function: ANGLE/D3D warns about early returns in these as uninitialized results.
float momentumM(int i, int j) {
  float result = 0.0;
  int iL = col(i - 1);
  int iR = col(i);
  float d = mFaceDepth(i, j);
  if (iL < 0 || iR < 0) {
    int ic = iL < 0 ? iR : iL;
    if (wetAt(ic, j)) result = (iL < 0 ? -1.0 : 1.0) * sqrt(uG * depthAt(ic, j)) * etaAt(ic, j);
  } else if (d > 0.0) {
    float m0 = mFlux(i, j);
    float nBar = nAtM(i, j);
    vec4 r = rowAt(j);
    float dxM = uRadius * r.r * uDLon;
    float rhs = -uG * d * (etaAt(iR, j) - etaAt(iL, j)) / dxM + r.b * nBar;
    if (uNonlinear) {
      float dq = m0 >= 0.0 ? qM(i, j) - qM(i - 1, j) : qM(i + 1, j) - qM(i, j);
      float ds = nBar >= 0.0 ? sM(i, j) - sM(i, j + 1) : sM(i, j - 1) - sM(i, j);
      rhs -= dq / dxM + ds / (uRadius * uDLat);
    }
    float fric = uN2 > 0.0 ? uG * uN2 * sqrt(m0 * m0 + nBar * nBar) / pow(d, 7.0 / 3.0) : 0.0;
    result = (m0 + uDt * rhs) / (1.0 + uDt * fric);
  }
  return result;
}

float momentumN(int i, int j) {
  float result = 0.0;
  if (j == 0 || j == uH) {
    int jc = j == 0 ? 0 : uH - 1;
    if (wetAt(i, jc)) result = (j == 0 ? 1.0 : -1.0) * sqrt(uG * depthAt(i, jc)) * etaAt(i, jc);
  } else {
    float d = nFaceDepth(i, j);
    if (d > 0.0) {
      float n0 = nRaw(i, j);
      float mBar = mAtN(i, j);
      vec4 r = rowAt(j);
      float dyM = uRadius * uDLat;
      float rhs = -uG * d * (etaAt(i, j - 1) - etaAt(i, j)) / dyM - r.a * mBar;
      if (uNonlinear) {
        float dp = mBar >= 0.0 ? pN(i, j) - pN(i - 1, j) : pN(i + 1, j) - pN(i, j);
        float dt2 = n0 >= 0.0 ? tN(i, j) - tN(i, j + 1) : tN(i, j - 1) - tN(i, j);
        rhs -= dp / (uRadius * r.g * uDLon) + dt2 / dyM;
      }
      float fric = uN2 > 0.0 ? uG * uN2 * sqrt(n0 * n0 + mBar * mBar) / pow(d, 7.0 / 3.0) : 0.0;
      result = (n0 + uDt * rhs) / (1.0 + uDt * fric);
    }
  }
  return result;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float m = p.y < uH ? momentumM(p.x, p.y) : 0.0;
  float n = p.x < uW ? momentumN(p.x, p.y) : 0.0;
  outColor = vec4(m, n, 0.0, 0.0);
}
`

// Probe gather: texel x of uProbes holds one linear cell index in r (-1 = none); writes eta and the cell-centred
// depth-mean velocity (mean of the two face fluxes over the total depth) as r, g, b; 0 outside the grid or dry.
export const gatherFragment = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uCell;
uniform sampler2D uFlux;
uniform sampler2D uStatic;
uniform sampler2D uProbes;
uniform int uW;
uniform float uDry;
out vec4 outColor;
void main() {
  float k = texelFetch(uProbes, ivec2(int(gl_FragCoord.x), 0), 0).r;
  vec4 result = vec4(0.0);
  if (k >= 0.0) {
    int ki = int(k + 0.5);
    ivec2 c = ivec2(ki % uW, ki / uW);
    float eta = texelFetch(uCell, c, 0).r;
    vec4 st = texelFetch(uStatic, c, 0);
    float d = st.r + eta;
    result.r = eta;
    if (st.g > 0.5 && d > uDry) {
      result.g = 0.5 * (texelFetch(uFlux, c, 0).r + texelFetch(uFlux, c + ivec2(1, 0), 0).r) / d;
      result.b = 0.5 * (texelFetch(uFlux, c, 0).g + texelFetch(uFlux, c + ivec2(0, 1), 0).g) / d;
    }
  }
  outColor = result;
}
`
