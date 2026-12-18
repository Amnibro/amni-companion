// A small float32 TFLite interpreter for the GNM v4 networks that are ordinary
// tensor graphs (the OpenXR expression mapper). Weights stay in the file the
// caller supplies; nothing here is a model.
const text = new TextDecoder()
function view(u8){return new DataView(u8.buffer, u8.byteOffset, u8.byteLength)}
function table(dv, pos){
  const vt = pos - dv.getInt32(pos, true), vsize = dv.getUint16(vt, true)
  const field = id => {const o = 4 + id * 2 < vsize ? dv.getUint16(vt + 4 + id * 2, true) : 0; return o ? pos + o : 0}
  return {field, u32: id => {const p = field(id); return p ? dv.getUint32(p, true) : 0}, i32: id => {const p = field(id); return p ? dv.getInt32(p, true) : 0}, i8: id => {const p = field(id); return p ? dv.getInt8(p) : 0}, u8: id => {const p = field(id); return p ? dv.getUint8(p) : 0},
    off: id => {const p = field(id); if (!p) return 0; const r = dv.getUint32(p, true); return r ? p + r : 0}}
}
function vecCount(dv, pos){return dv.getUint32(pos, true)}
function vecI32(dv, pos){if (!pos) return []; const n = vecCount(dv, pos), a = []; for (let i = 0; i < n; i++) a.push(dv.getInt32(pos + 4 + i * 4, true)); return a}
function vecOff(dv, pos){if (!pos) return []; const n = vecCount(dv, pos), a = []; for (let i = 0; i < n; i++){const p = pos + 4 + i * 4, r = dv.getUint32(p, true); a.push(r ? p + r : 0)} return a}
function fbString(dv, pos){if (!pos) return ''; const n = dv.getUint32(pos, true); return text.decode(new Uint8Array(dv.buffer, dv.byteOffset + pos + 4, n))}

const OP = {ADD: 0, MUL: 18, SUB: 41, FULLY_CONNECTED: 9, RESHAPE: 22, LOGISTIC: 14, MEAN: 40, CONCATENATION: 2, STRIDED_SLICE: 45, RSQRT: 76, GATHER_ND: 107, GELU: 150, RELU_0_TO_1: 152}

export function loadTflite(buffer){
  const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  if (u8.length < 8 || u8[4] !== 0x54 || u8[5] !== 0x46 || u8[6] !== 0x4c || u8[7] !== 0x33) throw new Error('Not a TFLite model.')
  const dv = view(u8), root = table(dv, dv.getUint32(0, true))
  const codes = vecOff(dv, root.off(1)).map(p => {const t = table(dv, p); const b = t.i32(3) || (t.i8(0) & 255); return b === 127 ? t.i32(3) : b})
  const buffers = vecOff(dv, root.off(4)).map(p => {const data = table(dv, p).off(0); if (!data) return new Uint8Array(0); const n = vecCount(dv, data); return u8.subarray(data + 4, data + 4 + n)})
  const subPos = vecOff(dv, root.off(2))[0]
  if (!subPos) throw new Error('TFLite model has no subgraph.')
  const sub = table(dv, subPos)
  const tensors = vecOff(dv, sub.off(0)).map(p => {const t = table(dv, p); return {shape: vecI32(dv, t.off(0)), type: t.i8(1), buffer: t.u32(2), name: fbString(dv, t.off(3))}})
  const operators = vecOff(dv, sub.off(3)).map(p => {const t = table(dv, p); const op = codes[t.u32(0)] ?? codes[t.i32(0)]; const opt = t.off(4); const fused = op === OP.FULLY_CONNECTED && opt ? table(dv, opt).u8(0) : 0; return {op, inputs: vecI32(dv, t.off(1)), outputs: vecI32(dv, t.off(2)), opt, fused}})
  const sliceMask = pos => {if (!pos) return {begin: 0, end: 0}; const t = table(dv, pos); return {begin: t.i32(0), end: t.i32(1), shrink: t.i32(4)}}
  return {tensors, operators, buffers, inputs: vecI32(dv, sub.off(1)), outputs: vecI32(dv, sub.off(2)), sliceMask}
}

function tensorData(model, index){
  const t = model.tensors[index], raw = model.buffers[t.buffer] || new Uint8Array(0)
  if (!raw.length) return null
  const copy = raw.byteOffset % 4 ? raw.slice() : raw
  if (t.type === 0) return new Float32Array(copy.buffer, copy.byteOffset, copy.byteLength / 4)
  if (t.type === 2) return new Int32Array(copy.buffer, copy.byteOffset, copy.byteLength / 4)
  throw new Error('Unsupported TFLite tensor type ' + t.type + (t.name ? ' (' + t.name + ')' : ''))
}
const shapeOf = (n, shape) => {const s = shape.length ? shape.slice() : [n]; const known = s.reduce((a, b) => a * (b || 1), 1); if (s.some(x => x === 0) && n) return [n]; return s}
const numel = s => (s.length ? s : [1]).reduce((a, b) => a * b, 1)

function broadcastShape(a, b){
  const n = Math.max(a.length, b.length), s = []
  for (let i = 0; i < n; i++){const x = a[a.length - 1 - i] || 1, y = b[b.length - 1 - i] || 1; if (x !== y && x !== 1 && y !== 1) throw new Error('Cannot broadcast shapes.'); s.push(Math.max(x, y))}
  return s.reverse()
}
function binOp(a, b, fn){
  const shape = broadcastShape(a.shape, b.shape), n = numel(shape), out = new Float32Array(n)
  const sa = strides(a.shape, shape), sb = strides(b.shape, shape)
  for (let i = 0; i < n; i++) out[i] = fn(a.data[offset(i, shape, sa)], b.data[offset(i, shape, sb)])
  return {data: out, shape}
}
function strides(src, dst){
  const s = new Array(dst.length), rs = rankStrides(src)
  for (let i = 0; i < dst.length; i++){const si = i - (dst.length - src.length); s[i] = si < 0 || src[si] === 1 ? 0 : rs[si]}
  return s
}
function rankStrides(shape){const s = new Array(shape.length); let r = 1; for (let i = shape.length - 1; i >= 0; i--){s[i] = shape[i] ? r : 0; r *= shape[i] || 1} return s}
function offset(index, shape, stride){let o = 0; for (let i = shape.length - 1; i >= 0; i--){const c = shape[i]; o += (index % c) * stride[i]; index = Math.floor(index / c)} return o}

const gelu = x => {const c = Math.sqrt(2 / Math.PI); const x3 = x * x * x; const t = Math.tanh(c * (x + 0.044715 * x3)); return 0.5 * x * (1 + t)}
function unary(a, fn){const out = new Float32Array(a.data.length); for (let i = 0; i < out.length; i++) out[i] = fn(a.data[i]); return {data: out, shape: a.shape.slice()}}

function fullyConnected(input, weight, bias){
  const ish = input.shape.length ? input.shape : [input.data.length]
  const inDim = ish[ish.length - 1], units = weight.shape[0], batch = input.data.length / inDim
  const out = new Float32Array(batch * units), X = input.data, W = weight.data, B = bias && bias.data
  for (let b = 0; b < batch; b++){const x0 = b * inDim; for (let u = 0; u < units; u++){let s = B ? B[u] : 0; const w0 = u * inDim; for (let i = 0; i < inDim; i++) s += X[x0 + i] * W[w0 + i]; out[b * units + u] = s}}
  return {data: out, shape: ish.slice(0, -1).concat([units])}
}
function stridedSlice(input, begin, end, strides, mask){
  const shape = input.shape.length ? input.shape : [input.data.length]
  const rank = shape.length, b = [], e = [], st = []
  for (let i = 0; i < rank; i++){
    const step = strides[i] || 1
    let bi = begin[i] || 0, ei = end[i] || 0
    if (mask.begin & (1 << i)) bi = step > 0 ? 0 : shape[i] - 1
    if (mask.end & (1 << i)) ei = step > 0 ? shape[i] : -1
    if (bi < 0) bi += shape[i]
    if (ei < 0) ei += shape[i]
    b.push(bi); e.push(ei); st.push(step)
  }
  const outShape = b.map((bi, i) => Math.max(0, Math.ceil((e[i] - bi) / st[i])))
  const out = new Float32Array(numel(outShape)), rs = rankStrides(shape)
  const idx = new Array(rank).fill(0)
  for (let n = 0; n < out.length; n++){
    let o = 0
    for (let i = 0; i < rank; i++) o += (b[i] + idx[i] * st[i]) * rs[i]
    out[n] = input.data[o]
    for (let i = rank - 1; i >= 0; i--){idx[i]++; if (idx[i] < outShape[i]) break; idx[i] = 0}
  }
  return {data: out, shape: outShape}
}
function concat(parts, axis){
  const shape = parts[0].shape.slice()
  if (axis < 0) axis += shape.length
  const sizes = parts.map(p => p.shape[axis] || p.data.length)
  shape[axis] = sizes.reduce((a, b) => a + b, 0)
  const out = new Float32Array(numel(shape))
  const outer = shape.slice(0, axis).reduce((a, b) => a * b, 1) || 1
  const inner = shape.slice(axis + 1).reduce((a, b) => a * b, 1) || 1
  let filled = 0
  for (let p = 0; p < parts.length; p++){
    const w = sizes[p], src = parts[p].data
    for (let o = 0; o < outer; o++) out.set(src.subarray(o * w * inner, (o + 1) * w * inner), o * shape[axis] * inner + filled * inner)
    filled += w
  }
  return {data: out, shape}
}
function reduceMean(input, axes, keep){
  const shape = input.shape.length ? input.shape : [input.data.length]
  const ax = new Set(axes.map(a => a < 0 ? shape.length + a : a))
  const outShape = []
  for (let i = 0; i < shape.length; i++) if (!ax.has(i)) outShape.push(shape[i]); else if (keep) outShape.push(1)
  const out = new Float32Array(Math.max(1, numel(outShape)))
  const counts = new Float32Array(out.length)
  const rs = rankStrides(shape)
  for (let i = 0; i < input.data.length; i++){
    let rem = i, o = 0, mul = 1
    const coord = new Array(shape.length)
    for (let k = shape.length - 1; k >= 0; k--){coord[k] = rem % shape[k]; rem = Math.floor(rem / shape[k])}
    for (let k = shape.length - 1, m = 1; k >= 0; k--){if (!ax.has(k)){o += coord[k] * m; m *= shape[k]} else if (keep) m *= 1}
    void rs; out[o] += input.data[i]; counts[o]++
  }
  for (let i = 0; i < out.length; i++) out[i] /= counts[i] || 1
  return {data: out, shape: outShape.length ? outShape : [1]}
}
function reshape(input, shape){
  const n = input.data.length, s = shape.slice()
  const missing = s.indexOf(-1)
  if (missing >= 0){const known = s.reduce((a, b) => b === -1 ? a : a * b, 1); s[missing] = known ? n / known : n}
  return {data: input.data, shape: s}
}
function gatherND(params, indices){
  const pShape = params.shape, iShape = indices.shape
  const k = iShape[iShape.length - 1]
  const outer = iShape.slice(0, -1).reduce((a, b) => a * b, 1) || 1
  const tail = pShape.slice(k), tailN = tail.reduce((a, b) => a * b, 1) || 1
  const out = new Float32Array(outer * tailN), prs = rankStrides(pShape), idx = indices.data
  for (let o = 0; o < outer; o++){
    let base = 0
    for (let j = 0; j < k; j++) base += idx[o * k + j] * prs[j]
    out.set(params.data.subarray(base * tailN, base * tailN + tailN), o * tailN)
  }
  return {data: out, shape: iShape.slice(0, -1).concat(tail)}
}

function asFloat(rec){return rec.data instanceof Float32Array ? rec : {data: Float32Array.from(rec.data), shape: rec.shape}}
function asIndex(rec){if (rec.data instanceof Int32Array) return Array.from(rec.data); const a = []; for (let i = 0; i < rec.data.length; i++) a.push(rec.data[i]); return a}

export function runTflite(model, inputs){
  const mem = model.tensors.map((t, i) => {const d = tensorData(model, i); return d ? {data: d, shape: t.shape.slice()} : null})
  model.inputs.forEach((ti, k) => {const src = inputs[k]; mem[ti] = {data: src instanceof Float32Array ? src : Float32Array.from(src), shape: model.tensors[ti].shape.slice()}})
  for (const op of model.operators){
    const at = i => {const id = op.inputs[i], v = mem[id]; if (!v) throw new Error('Missing tensor ' + id + ' for op ' + op.op + ' inputs ' + op.inputs.join(',')); return v}
    let y
    switch (op.op){
      case OP.STRIDED_SLICE: y = stridedSlice(asFloat(at(0)), asIndex(at(1)), asIndex(at(2)), asIndex(at(3)), model.sliceMask(op.opt)); break
      case OP.CONCATENATION: {const axis = op.inputs.length ? -1 : -1; y = concat(op.inputs.map((_, i) => asFloat(at(i))), axis)}; break
      case OP.FULLY_CONNECTED: y = fullyConnected(asFloat(at(0)), asFloat(at(1)), op.inputs[2] >= 0 ? asFloat(at(2)) : null); if (op.fused === 1){for (let i = 0; i < y.data.length; i++) if (y.data[i] < 0) y.data[i] = 0} break
      case OP.MUL: y = binOp(asFloat(at(0)), asFloat(at(1)), (x, z) => x * z); break
      case OP.ADD: y = binOp(asFloat(at(0)), asFloat(at(1)), (x, z) => x + z); break
      case OP.SUB: y = binOp(asFloat(at(0)), asFloat(at(1)), (x, z) => x - z); break
      case OP.MEAN: y = reduceMean(asFloat(at(0)), asIndex(at(1)), false); break
      case OP.RESHAPE: y = reshape(asFloat(at(0)), asIndex(at(1))); break
      case OP.RSQRT: y = unary(asFloat(at(0)), x => 1 / Math.sqrt(x)); break
      case OP.GELU: y = unary(asFloat(at(0)), gelu); break
      case OP.GATHER_ND: y = gatherND(asFloat(at(0)), {data: asIndex(at(1)), shape: at(1).shape}); break
      case OP.LOGISTIC: y = unary(asFloat(at(0)), x => 1 / (1 + Math.exp(-x))); break
      case OP.RELU_0_TO_1: y = unary(asFloat(at(0)), x => x < 0 ? 0 : x > 1 ? 1 : x); break
      default: throw new Error('Unsupported TFLite operator ' + op.op)
    }
    mem[op.outputs[0]] = y
  }
  return model.outputs.map(i => mem[i])
}

export function runExpressionMapper(model, expression){
  if (expression.length !== 383) throw new Error('GNM v4 expression mapper expects 383 PCA coefficients.')
  const [out] = runTflite(model, [expression])
  return out.data
}
