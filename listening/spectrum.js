// 纯实数序列的离散傅里叶变换。
// 核心为迭代 radix-2 FFT；非 2 的幂长度用 Bluestein 恒等式转换后复用核心，
// 因此任意帧长（样帧数与对齐时间不变）都可在离散频点上做替换。
const PI2 = Math.PI * 2;

function fftPow2(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const table = new Float64Array(half);
    for (let k = 0; k < half; k++) table[k] = PI2 * k / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const at = start + k, pair = at + half;
        const cos = Math.cos(table[k]), sin = Math.sin(table[k]);
        const tr = re[pair] * cos + im[pair] * sin;
        const ti = im[pair] * cos - re[pair] * sin;
        re[pair] = re[at] - tr; im[pair] = im[at] - ti;
        re[at] += tr; im[at] += ti;
      }
    }
  }
}

function ifftPow2(re, im) {
  const n = re.length;
  for (let i = 0; i < n; i++) im[i] = -im[i];
  fftPow2(re, im);
  for (let i = 0; i < n; i++) { re[i] /= n; im[i] = -im[i] / n; }
}

function nextPow2(n) {
  return 2 ** Math.ceil(Math.log2(n));
}

// Bluestein：把任意长度 N 的 DFT 化为长度 M(>=2N-1) 的循环卷积。
// sign = -1 正变换（e^-j），sign = +1 逆变换（e^+j，带 1/N）。
function bluestein(re, im, sign) {
  const n = re.length;
  const m = nextPow2(2 * n - 1);
  const uRe = new Float64Array(m), uIm = new Float64Array(m);
  const vRe = new Float64Array(m), vIm = new Float64Array(m);
  for (let k = 0; k < n; k++) {
    const phase = PI2 * (k * k % (2 * n)) / (2 * n);
    const cos = Math.cos(phase), sin = Math.sin(phase);
    // u[k] = x[k] * e^(sign*j*pi*k^2/N)
    uRe[k] = re[k] * cos - sign * im[k] * sin;
    uIm[k] = im[k] * cos + sign * re[k] * sin;
    // v[+k] = e^(-sign*j*pi*k^2/N)，负索引 q 映射到 M+q
    vRe[k] = cos; vIm[k] = -sign * sin;
    if (k > 0) {
      vRe[m - k] = cos; vIm[m - k] = -sign * sin;
    }
  }
  fftPow2(uRe, uIm);
  fftPow2(vRe, vIm);
  const cRe = new Float64Array(m), cIm = new Float64Array(m);
  for (let k = 0; k < m; k++) {
    cRe[k] = uRe[k] * vRe[k] - uIm[k] * vIm[k];
    cIm[k] = uIm[k] * vRe[k] + uRe[k] * vIm[k];
  }
  ifftPow2(cRe, cIm);
  const scale = sign > 0 ? 1 / n : 1;
  for (let k = 0; k < n; k++) {
    const phase = PI2 * (k * k % (2 * n)) / (2 * n);
    const cos = Math.cos(phase), sin = Math.sin(phase);
    const convRe = cRe[k], convIm = cIm[k];
    // 乘 e^(sign*j*pi*k^2/N)
    re[k] = scale * (convRe * cos - sign * convIm * sin);
    im[k] = scale * (convIm * cos + sign * convRe * sin);
  }
}

export function dft(re, im) {
  const n = re.length;
  if (im.length !== n) throw Error('DFT 实部虚部长度须一致');
  const outRe = Float64Array.from(re), outIm = Float64Array.from(im);
  if (n > 1 && (n & (n - 1)) === 0) fftPow2(outRe, outIm);
  else bluestein(outRe, outIm, -1);
  return { re: outRe, im: outIm };
}

export function idft(re, im) {
  const n = re.length;
  if (im.length !== n) throw Error('IDFT 实部虚部长度须一致');
  const outRe = Float64Array.from(re), outIm = Float64Array.from(im);
  if (n > 1 && (n & (n - 1)) === 0) ifftPow2(outRe, outIm);
  else bluestein(outRe, outIm, +1);
  return { re: outRe, im: outIm };
}

// 实信号的完整频谱（长度等于帧数），频点 k 与 N-k 天然共轭。
export function realDft(samples) {
  const n = samples.length;
  return dft(Float64Array.from(samples), new Float64Array(n));
}

export function realIdft(re, im) {
  const back = idft(re, im);
  return Float32Array.from(back.re, value => value);
}
