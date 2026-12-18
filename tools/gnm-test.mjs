import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateRawSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {OPENXR_NAMES,GAZE_INDEX,JOINTS,GAZE_LIMIT,SOURCES,gazeFromJoints,gazeFromLandmarks,gazeFromIris,applyGaze,mediapipeToOpenXR,weightsForNames,landmarksToOpenXR,finalizeOpenXR,validateHead,neutralParameters,parseGnmNpz,buildOpenXRHeadGlb,GnmPipeline,classifyTflite} from '../web/js/gnm.js'
import {loadTflite,runExpressionMapper} from '../web/js/tflite.js'

const near = (a, b, e = 1e-5) => assert.ok(Math.abs(a - b) <= e, `${a} !~ ${b}`)

test('OpenXR catalog has 68 shapes, 8 gaze and 5 tongue', () => {
  assert.equal(OPENXR_NAMES.length, 68)
  assert.deepEqual(GAZE_INDEX, [14, 15, 16, 17, 18, 19, 20, 21])
  assert.deepEqual(OPENXR_NAMES.slice(63), ['tongue_out', 'tongue_left', 'tongue_right', 'tongue_up', 'tongue_down'])
  assert.deepEqual(JOINTS, ['neck', 'head', 'left_eye', 'right_eye'])
  assert.equal(GAZE_LIMIT, 0.6)
  assert.equal(SOURCES.head.sha256.length, 64)
  assert.match(SOURCES.mapper.url, /google\/gnm-expression-mapper-v4/)
  assert.equal(SOURCES.gmr.optional, true)
})

test('OpenXR blendshapes map onto ARKit, VRM and native names', () => {
  const w = new Float32Array(68)
  w[32] = 1
  w[24] = 0.5
  w[16] = 0.8
  w[18] = 0.25
  w[63] = 1
  w[12] = 1
  const names = ['mouthSmileLeft', 'jawOpen', 'jaw_drop', 'eyeLookOutLeft', 'eyeLookInLeft', 'tongueOut', 'Blink', 'Joy', 'brow_lowerer_l']
  const got = weightsForNames(w, names)
  near(got.mouthSmileLeft, 1)
  near(got.jawOpen, 0.5)
  near(got.jaw_drop, 0.5)
  near(got.eyeLookOutLeft, 0.8)
  near(got.eyeLookInLeft, 0.25)
  assert.equal(got.tongueOut, 1)
  assert.equal(got.Blink, 1)
  assert.equal(got.Joy, 1)
  assert.equal(got.brow_lowerer_l, 0)
  const smile = new Float32Array(52)
  smile[44] = 0.9
  smile[45] = 0.4
  const ox = mediapipeToOpenXR(smile)
  near(ox[32], 0.9)
  near(ox[33], 0.4)
  assert.equal(ox[24], 0)
})

test('eyeball joints fill gaze when the mapper returns zeros', () => {
  const rot = new Float32Array(12)
  rot[6] = 0.3
  rot[7] = 0.6
  const g = gazeFromJoints(rot)
  assert.equal(g[2], 1)
  assert.equal(g[0], 0.5)
  assert.equal(g[4], 0)
  assert.equal(g[6], 0)
  assert.equal(g[3], 0)
  const mapped = new Float32Array(68)
  mapped[24] = 0.4
  const out = finalizeOpenXR(mapped, {source: 'expression-mapper', joints: rot})
  near(out[24], 0.4)
  near(out[16], 1)
  near(out[14], 0.5)
  assert.ok(GAZE_INDEX.every(i => out[i] === 0 || i === 16 || i === 14))
  const kept = new Float32Array(68)
  kept[20] = 0.4
  const stay = finalizeOpenXR(kept, {source: 'openxr', joints: rot})
  near(stay[20], 0.4)
  assert.equal(stay[16], 0)
})

test('landmark and iris gaze use image axes and can be mirrored', () => {
  const pts = new Float32Array(8)
  pts.set([0, 0, 10, 0, 4, 0], 0)
  pts.set([20, 0], 6)
  const regions = {leftEye: [2], leftOrbital: [0, 1], rightEye: [], rightOrbital: []}
  const neutral = new Float32Array(pts)
  const moved = new Float32Array(pts)
  moved[4] = 6.5
  moved[5] = 2
  const g = gazeFromLandmarks(moved, regions, neutral, false)
  assert.ok(g[2] > 0.5)
  assert.ok(g[0] > 0.5)
  assert.equal(g[4], 0)
  const flip = gazeFromLandmarks(moved, regions, neutral, true)
  assert.equal(flip[2], 0)
  assert.ok(flip[4] > 0.5)
  const iris = gazeFromIris({left: {iris: {x: 2, y: 1}, outer: {x: 0, y: 0}, inner: {x: 2, y: 0}, top: {x: 1, y: -1}, bottom: {x: 1, y: 1}}, right: null}, false)
  assert.ok(iris[2] > 0)
  assert.ok(iris[0] > 0)
  const applied = applyGaze(new Float32Array(68), g)
  assert.equal(applied[16], g[2])
})

test('GLR-style landmarks become jaw, blink, smile and tongue shapes', () => {
  const pts = new Float32Array(20)
  const regions = {leftEye: [0, 1], rightEye: [2, 3], leftBrow: [], rightBrow: [], upperLip: [4, 5], lowerLip: [6, 7], tongue: [8], leftOrbital: [], rightOrbital: []}
  pts.set([0, 0, 10, 0], 0)
  pts.set([0, 0, 10, 0], 4)
  pts.set([0, 10, 10, 8], 8)
  pts.set([0, 22, 10, 22], 12)
  pts.set([5, 30], 16)
  const w = landmarksToOpenXR(pts, regions)
  assert.equal(w[12], 1)
  assert.ok(w[24] > 0.8)
  assert.equal(w[63] > 0, true)
})

test('GNM head parameters accept the OpenXR variant and reject a bad one', () => {
  const ok = validateHead({version: '4.0', variant: 'openxr_head', jointNames: ['neck', 'Head', 'left eye', 'right_eye'], expressionNames: OPENXR_NAMES, identityNames: Array(126).fill('id'), parents: [-1, 0, 1, 1]})
  assert.equal(ok.ok, true)
  assert.equal(ok.expressionDim, 68)
  assert.equal(ok.identityDim, 126)
  const full = validateHead({version: '4.0', variant: 'head', expressionDim: 383, identityDim: 253, jointNames: JOINTS})
  assert.equal(full.ok, true)
  const bad = validateHead({version: '3.0', variant: 'openxr_head', expressionDim: 68})
  assert.equal(bad.ok, false)
  const n = neutralParameters('openxr_head')
  assert.equal(n.identity.length, 126)
  assert.equal(n.expression.length, 68)
  assert.equal(n.rotations.length, 12)
  assert.equal(n.expression.reduce((s, v) => s + v, 0), 0)
})

function npy(descr, shape, bytes){
  const header = `{'descr': '${descr}', 'fortran_order': False, 'shape': (${shape.join(', ')}${shape.length === 1 ? ',' : ''}), }`
  const pad = header.length + 1
  const hlen = (10 + pad + 15 & ~15) - 10
  const h = new Uint8Array(hlen)
  h.set(new TextEncoder().encode(header))
  h.fill(32, header.length, hlen - 1)
  h[hlen - 1] = 0x0a
  const out = new Uint8Array(10 + hlen + bytes.length)
  out.set([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0])
  out[8] = hlen & 255
  out[9] = hlen >> 8
  out.set(h, 10)
  out.set(bytes, 10 + hlen)
  return out
}
function unicodeScalar(str, chars){
  const raw = new Uint8Array(chars * 4)
  const dv = new DataView(raw.buffer)
  for (let i = 0; i < str.length; i++) dv.setUint32(i * 4, str.codePointAt(i), true)
  return npy(`<U${chars}`, [], raw)
}
function unicodeList(list, chars){
  const raw = new Uint8Array(list.length * chars * 4)
  const dv = new DataView(raw.buffer)
  list.forEach((s, i) => {for (let c = 0; c < s.length; c++) dv.setUint32((i * chars + c) * 4, s.codePointAt(c), true)})
  return npy(`<U${chars}`, [list.length], raw)
}
function zipStore(files){
  const parts = []
  for (const [name, data] of Object.entries(files)){
    const n = new TextEncoder().encode(name)
    const local = new Uint8Array(30 + n.length + data.length)
    const dv = new DataView(local.buffer)
    dv.setUint32(0, 0x04034b50, true)
    dv.setUint16(8, 0, true)
    dv.setUint32(18, data.length, true)
    dv.setUint32(22, data.length, true)
    dv.setUint16(26, n.length, true)
    local.set(n, 30)
    local.set(data, 30 + n.length)
    parts.push(local)
  }
  const size = parts.reduce((s, p) => s + p.length, 0)
  const out = new Uint8Array(size)
  let o = 0
  for (const p of parts){out.set(p, o); o += p.length}
  return out
}

test('npz head round-trips and exports a rigged OpenXR glTF', async () => {
  const pos = new Float32Array([0, 0, 0.1, 0.02, 0.05, 0.12, -0.02, 0.05, 0.12, 0, -0.04, 0.08])
  const expr = new Float32Array(68 * 4 * 3)
  expr[0] = 0.01
  const files = {
    'version.npy': unicodeScalar('4.0', 3),
    'variant.npy': unicodeScalar('openxr_head', 11),
    'joint_names.npy': unicodeList(['neck', 'head', 'left_eye', 'right_eye'], 9),
    'expression_names.npy': unicodeList(OPENXR_NAMES.slice(0, 2).concat(Array(66).fill('x')), 22),
    'identity_names.npy': unicodeList(Array.from({length: 126}, (_, i) => 'i' + i), 9),
    'template_vertex_positions.npy': npy('<f4', [4, 3], new Uint8Array(pos.buffer)),
    'template_joint_positions.npy': npy('<f4', [4, 3], new Uint8Array(new Float32Array([0, 0.13, 0, 0, 0.21, 0.02, 0.03, 0.3, 0.1, -0.03, 0.3, 0.1]).buffer)),
    'joint_parent_indices.npy': npy('<i4', [4], new Uint8Array(new Int32Array([-1, 0, 1, 1]).buffer)),
    'expression_basis.npy': npy('<f4', [68, 4, 3], new Uint8Array(expr.buffer)),
    'skinning_weights.npy': npy('<f4', [4, 4], new Uint8Array(new Float32Array([0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]).buffer)),
    'triangles.npy': npy('<i4', [2, 3], new Uint8Array(new Int32Array([0, 1, 2, 0, 2, 3]).buffer))
  }
  files['expression_names.npy'] = unicodeList(OPENXR_NAMES, 22)
  const parsed = await parseGnmNpz(zipStore(files))
  assert.equal(parsed.meta.ok, true)
  assert.equal(parsed.version, '4.0')
  assert.equal(parsed.variant, 'openxr_head')
  assert.equal(parsed.expression_names[24], 'jaw_drop')
  const glb = new Uint8Array(buildOpenXRHeadGlb({positions: parsed.template_vertex_positions, triangles: parsed.triangles, expression: parsed.expression_basis, expressionNames: parsed.expression_names, skinning_weights: parsed.skinning_weights, jointPositions: parsed.template_joint_positions}))
  assert.equal(String.fromCharCode(...glb.slice(0, 4)), 'glTF')
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength)
  const jl = dv.getUint32(12, true)
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jl)))
  assert.equal(json.asset.extras.gnm, 'openxr-head')
  assert.equal(json.meshes[0].extras.targetNames.length, 68)
  assert.equal(json.meshes[0].extras.targetNames[63], 'tongue_out')
  assert.deepEqual(json.nodes.slice(0, 4).map(n => n.name), ['hips', 'spine', 'chest', 'upper_chest'])
  assert.ok(json.nodes.some(n => n.name === 'left_eye'))
  assert.ok(json.skins[0].joints.length >= 16)
  const pipe = new GnmPipeline()
  assert.deepEqual(pipe.drive({}), {ready: false, weights: null, reason: 'assets-not-loaded', source: 'none'})
  const face = new Float32Array(55)
  face[44] = 1
  const driven = pipe.drive({mediapipe: face, names: ['mouthSmileLeft', 'jawOpen']})
  assert.equal(driven.ready, true)
  assert.equal(driven.source, 'mediapipe-fallback')
  assert.equal(driven.names.mouthSmileLeft, 1)
  assert.equal(pipe.drive({pca: new Float32Array(383)}).ready, false)
  const dead = pipe.noteAsset('file', new Uint8Array([1, 2, 3, 4]))
  assert.equal(dead.ok, false)
})

test('deflate zip and expression mapper stay optional', async () => {
  const raw = npy('<f4', [2], new Uint8Array(new Float32Array([1, 2]).buffer))
  const z = deflateRawSync(raw)
  const name = new TextEncoder().encode('notes.npy')
  const local = new Uint8Array(30 + name.length + z.length)
  const dv = new DataView(local.buffer)
  dv.setUint32(0, 0x04034b50, true)
  dv.setUint16(8, 8, true)
  dv.setUint32(18, z.length, true)
  dv.setUint32(22, raw.length, true)
  dv.setUint16(26, name.length, true)
  local.set(name, 30)
  local.set(z, 30 + name.length)
  await assert.rejects(() => parseGnmNpz(local), /GNM head/)
  const mapper = '/tmp/gnm/mapper.tflite'
  let buf = null
  try { buf = readFileSync(mapper) } catch { /* weights are not part of the repo */ }
  if (!buf) return
  const model = loadTflite(buf)
  assert.equal(classifyTflite(model), 'mapper')
  const y = runExpressionMapper(model, new Float32Array(383))
  assert.equal(y.length, 68)
  assert.ok(GAZE_INDEX.every(i => y[i] === 0))
  const pipe = new GnmPipeline()
  pipe.loadMapper(buf)
  const frame = pipe.drive({pca: new Float32Array(383), joints: (() => {const r = new Float32Array(12); r[7] = -0.6; return r})(), names: ['eyeLookInLeft', 'eyeLookOutRight', 'eyes_look_right_l']})
  assert.equal(frame.source, 'expression-mapper')
  near(frame.weights[18], 1)
  near(frame.names.eyeLookInLeft, 1)
  assert.equal(frame.names.eyeLookOutRight || 0, 0)
})
