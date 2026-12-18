// Google GNM v4 (Apache-2.0) face animation for the companion.
// Drives avatars from OpenXR blendshapes. Model weights are never bundled:
// callers pass bytes downloaded from the official Hugging Face repos or dropped
// in by the user. Nothing here identifies a person.
import {loadTflite, runExpressionMapper} from './tflite.js'

export const OPENXR_NAMES = ['brow_lowerer_l','brow_lowerer_r','cheek_puff_l','cheek_puff_r','cheek_raiser_l','cheek_raiser_r','cheek_suck_l','cheek_suck_r','chin_raiser_b','chin_raiser_t','dimpler_l','dimpler_r','eyes_closed_l','eyes_closed_r','eyes_look_down_l','eyes_look_down_r','eyes_look_left_l','eyes_look_left_r','eyes_look_right_l','eyes_look_right_r','eyes_look_up_l','eyes_look_up_r','inner_brow_raiser_l','inner_brow_raiser_r','jaw_drop','jaw_sideways_left','jaw_sideways_right','jaw_thrust','lid_tightener_l','lid_tightener_r','lip_corner_depressor_l','lip_corner_depressor_r','lip_corner_puller_l','lip_corner_puller_r','lip_funneler_lb','lip_funneler_lt','lip_funneler_rb','lip_funneler_rt','lip_pressor_l','lip_pressor_r','lip_pucker_l','lip_pucker_r','lip_stretcher_l','lip_stretcher_r','lip_suck_lb','lip_suck_lt','lip_suck_rb','lip_suck_rt','lip_tightener_l','lip_tightener_r','lips_toward','lower_lip_depressor_l','lower_lip_depressor_r','mouth_left','mouth_right','nose_wrinkler_l','nose_wrinkler_r','outer_brow_raiser_l','outer_brow_raiser_r','upper_lid_raiser_l','upper_lid_raiser_r','upper_lip_raiser_l','upper_lip_raiser_r','tongue_out','tongue_left','tongue_right','tongue_up','tongue_down']
export const GAZE_INDEX = [14, 15, 16, 17, 18, 19, 20, 21]
export const TONGUE_INDEX = [63, 64, 65, 66, 67]
export const JOINTS = ['neck', 'head', 'left_eye', 'right_eye']
export const GAZE_LIMIT = 0.6
export const PCA_DIM = 383
export const FULL_IDENTITY_DIM = 253
export const OPENXR_IDENTITY_DIM = 126
export const GLR_LANDMARKS = 729
export const GLR_CROP = 448

// GLR-Small landmark ids (dense_663_with_tongue) that land on these GNM vertex
// groups. Derived from google/glr-v4 metadata plus gnm_openxr_head vertex groups.
export const GLR_REGIONS = {
  leftEye: [291,292,293,294,295,296,297,298],
  rightEye: [647,648,649,650,651,652,653,654],
  leftOrbital: [34,35,36,37,38,39,40,41,42,43,46,50,156,157,158,159,160,161,162,163,164,165,166,167,168,169,170,171,172,173,174,175,176,177,178,179,180,181,182,183,184,185,186,187,188,189,190,191,192,193,194,195,196,197,198,199,200,201,202,203],
  rightOrbital: [419,420,421,422,423,424,425,426,427,428,431,435,527,528,529,530,531,532,533,534,535,536,537,538,539,540,541,542,543,544,545,546,547,548,549,550,551,552,553,554,555,556,557,558,559,560,561,562,563,564,565,566,567,568,569,570,571,572,573,574],
  leftBrow: [9,10,11,12,13,14,37,38,41,42,43,44,202],
  rightBrow: [395,396,397,398,399,400,422,423,426,427,428,429,573],
  midBrow: [2,5,6,9,47,48,395,432,433],
  upperLip: [128,129,130,131,132,133,134,226,227,228,229,230,231,232,311,312,313,314,315,504,505,506,507,508,509,597,598,599,600,601,602,665,666,667,668],
  lowerLip: [135,136,137,138,139,140,141,142,233,234,235,236,237,238,239,316,317,318,319,320,510,511,512,513,514,515,516,603,604,605,606,607,608,669,670,671,672],
  chin: [91,92,94,95,96,116,474,476,477,494],
  tongue: [357,358,359,360,361,362,363,364,365,366,367,368,369,370,371,372,373,374,375,376,377,378,379,380,381,382,383,384,385,386,387,388,389,390,391,392,393,394,701,702,703,704,705,706,707,708,709,710,711,712,713,714,715,716,717,718,719,720,721,722,723,724,725,726,727,728],
  nose: [0,1,3,4,5,7,8,19,20,45,46,48,49,51,52,68,69,70,71,72,117,146,147,148,149,150,151,213,214,215,216,405,406,430,431,433,434,436,437,452,453,454,455,456,495,520,521,522,584,585,586,587]
}

export const SOURCES = {
  head: {file: 'gnm_openxr_head.npz', bytes: 33613623, sha256: '92b12b276fa9612c529ff58ff68847691ba31ec3551f498f8f7e32a5dc544229', url: 'https://huggingface.co/google/gnm-v4/resolve/main/v4_0/gnm_openxr_head.npz', repo: 'https://huggingface.co/google/gnm-v4', license: 'Apache-2.0'},
  mapper: {file: 'gnm_head_pca_to_openxr_v4_0.tflite', bytes: 2707332, sha256: '3ad858ea7c74dc6f01af3a76f442717d99de555d19616254a2271d0b5df97ea1', url: 'https://huggingface.co/google/gnm-expression-mapper-v4/resolve/main/v4_0/tflite/gnm_head_pca_to_openxr/model.tflite', repo: 'https://huggingface.co/google/gnm-expression-mapper-v4', license: 'Apache-2.0'},
  glr: {file: 'glr_head_small_v4_0.tflite', bytes: 33359088, sha256: '3bc19356b095dd4973e9781c771eb0838787f7dc5c3e1544b56c7670d01cb174', url: 'https://huggingface.co/google/glr-v4/resolve/main/v4_0/tflite/glr_head_small/model.tflite', repo: 'https://huggingface.co/google/glr-v4', license: 'Apache-2.0'},
  gmr: {file: 'gmr_head_v4_0.tflite', bytes: 1872660656, sha256: '', url: 'https://huggingface.co/google/gmr-v4/resolve/main/v4_0/tflite/gmr_head/model.tflite', repo: 'https://huggingface.co/google/gmr-v4', license: 'Apache-2.0', optional: true}
}
export const PROJECT = {repo: 'https://github.com/google/GNM', page: 'https://google.github.io/GNM/', license: 'Apache-2.0', title: 'GNM Head: A Generative aNthropometric Model of the human head', report: 'https://arxiv.org/abs/2607.23687'}

const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x
const norm = s => String(s || '').toLowerCase().replace(/[\s_-]+/g, '')
function canonicalJoint(s){const n = String(s || '').toLowerCase().replace(/[\s-]+/g, '_'); if (n === 'lefteye' || n === 'left_eye' || n === 'eye_l') return 'left_eye'; if (n === 'righteye' || n === 'right_eye' || n === 'eye_r') return 'right_eye'; if (n === 'neck') return 'neck'; if (n === 'head') return 'head'; return n}

export function emptyOpenXR(){return new Float32Array(68)}
export function gazeActive(w, eps = 1e-3){let m = 0; for (const i of GAZE_INDEX) m = Math.max(m, Math.abs(w[i] || 0)); return m >= eps}

// Axis-angle, GNM head frame: +x pitch looks down, +y yaw looks toward +x
// (the character's left). The OpenXR mapper's eight eyes_look channels stay 0,
// so gaze is taken from these eyeball joints. limit is the demo eye range, 0.6 rad.
export function gazeFromJoints(rot, limit = GAZE_LIMIT){
  const r = jointRots(rot), g = new Float32Array(8), lim = limit > 0 ? limit : GAZE_LIMIT
  for (let eye = 0; eye < 2; eye++){
    const rx = r[(eye + 2) * 3] || 0, ry = r[(eye + 2) * 3 + 1] || 0
    g[eye] = clamp01(rx / lim)
    g[2 + eye] = clamp01(ry / lim)
    g[4 + eye] = clamp01(-ry / lim)
    g[6 + eye] = clamp01(-rx / lim)
  }
  return g
}
function jointRots(rot){
  if (!rot) return new Float32Array(12)
  if (rot.left || rot.right){const o = new Float32Array(12); const put = (j, v) => v && o.set(v.slice(0, 3), j * 3); put(2, rot.left); put(3, rot.right); return o}
  const a = rot.length >= 12 ? rot : null
  if (a) return Float32Array.from(a.slice ? a.slice(0, 12) : a)
  return new Float32Array(12)
}

function centroid(pts, ids){
  let x = 0, y = 0, n = 0
  for (const i of ids || []){const k = i * 2; if (k + 1 >= pts.length) continue; x += pts[k]; y += pts[k + 1]; n++}
  return n ? [x / n, y / n] : null
}
function spanOf(pts, ids, axis){
  let lo = Infinity, hi = -Infinity
  for (const i of ids || []){const v = pts[i * 2 + axis]; if (v < lo) lo = v; if (v > hi) hi = v}
  return hi > lo ? hi - lo : 0
}
// Image space, origin top-left, +x right, +y down (GLR and MediaPipe). For an
// unmirrored face looking at the camera, image +x is the subject's left.
function gazePair(dx, dy, scale, mirror){
  const s = Math.max(scale, 1e-4)
  let left = clamp01(dx / s), right = clamp01(-dx / s), down = clamp01(dy / s), up = clamp01(-dy / s)
  if (mirror){const a = left; left = right; right = a}
  return [down, left, right, up]
}
export function gazeFromLandmarks(pts, regions = GLR_REGIONS, neutral, mirror = false){
  const g = new Float32Array(8)
  const one = (eyeIds, orbIds, eye) => {
    const e = centroid(pts, eyeIds), o = centroid(pts, orbIds.length ? orbIds : eyeIds)
    if (!e || !o) return
    let rx = 0, ry = 0
    if (neutral){const ne = centroid(neutral, eyeIds), no = centroid(neutral, orbIds.length ? orbIds : eyeIds); if (ne && no){rx = ne[0] - no[0]; ry = ne[1] - no[1]}}
    const sc = Math.max(spanOf(pts, orbIds.length ? orbIds : eyeIds, 0) * 0.22, spanOf(pts, eyeIds, 0) * 0.35, 1e-3)
    const q = gazePair(e[0] - o[0] - rx, e[1] - o[1] - ry, sc, mirror)
    g[eye] = q[0]; g[2 + eye] = q[1]; g[4 + eye] = q[2]; g[6 + eye] = q[3]
  }
  one(regions.leftEye, regions.leftOrbital || [], 0)
  one(regions.rightEye, regions.rightOrbital || [], 1)
  return g
}
// iris/outer/inner/top/bottom are {x,y}. outer is the corner toward the temple.
export function gazeFromIris(eyes, mirror = false){
  const g = new Float32Array(8)
  const one = (e, eye) => {
    if (!e?.iris || !e.outer || !e.inner) return
    const cx = (e.outer.x + e.inner.x) / 2, cy = ((e.top?.y ?? e.outer.y) + (e.bottom?.y ?? e.inner.y)) / 2
    const sc = Math.max(Math.hypot(e.inner.x - e.outer.x, e.inner.y - e.outer.y) * 0.45, 1e-4)
    const q = gazePair(e.iris.x - cx, e.iris.y - cy, sc, mirror)
    g[eye] = q[0]; g[2 + eye] = q[1]; g[4 + eye] = q[2]; g[6 + eye] = q[3]
  }
  one(eyes?.left, 0); one(eyes?.right, 1)
  return g
}
export function applyGaze(weights, gaze){
  const w = weights instanceof Float32Array ? new Float32Array(weights) : Float32Array.from(weights)
  if (w.length < 68){const n = new Float32Array(68); n.set(w); return applyGaze(n, gaze)}
  if (!gazeActive(w) && gaze) for (let k = 0; k < 8; k++) w[GAZE_INDEX[k]] = clamp01(gaze[k] || 0)
  return w
}

const MP = ['_neutral','browDownLeft','browDownRight','browInnerUp','browOuterUpLeft','browOuterUpRight','cheekPuff','cheekSquintLeft','cheekSquintRight','eyeBlinkLeft','eyeBlinkRight','eyeLookDownLeft','eyeLookDownRight','eyeLookInLeft','eyeLookInRight','eyeLookOutLeft','eyeLookOutRight','eyeLookUpLeft','eyeLookUpRight','eyeSquintLeft','eyeSquintRight','eyeWideLeft','eyeWideRight','jawForward','jawLeft','jawOpen','jawRight','mouthClose','mouthDimpleLeft','mouthDimpleRight','mouthFrownLeft','mouthFrownRight','mouthFunnel','mouthLeft','mouthLowerDownLeft','mouthLowerDownRight','mouthPressLeft','mouthPressRight','mouthPucker','mouthRight','mouthRollLower','mouthRollUpper','mouthShrugLower','mouthShrugUpper','mouthSmileLeft','mouthSmileRight','mouthStretchLeft','mouthStretchRight','mouthUpperUpLeft','mouthUpperUpRight','noseSneerLeft','noseSneerRight']
const MP_TO_OX = {browDownLeft:[0],browDownRight:[1],browInnerUp:[22,23],browOuterUpLeft:[57],browOuterUpRight:[58],cheekPuff:[2,3],cheekSquintLeft:[4],cheekSquintRight:[5],eyeBlinkLeft:[12],eyeBlinkRight:[13],eyeLookDownLeft:[14],eyeLookDownRight:[15],eyeLookInLeft:[18],eyeLookInRight:[17],eyeLookOutLeft:[16],eyeLookOutRight:[19],eyeLookUpLeft:[20],eyeLookUpRight:[21],eyeSquintLeft:[28],eyeSquintRight:[29],eyeWideLeft:[59],eyeWideRight:[60],jawForward:[27],jawLeft:[25],jawOpen:[24],jawRight:[26],mouthClose:[50],mouthDimpleLeft:[10],mouthDimpleRight:[11],mouthFrownLeft:[30],mouthFrownRight:[31],mouthFunnel:[34,35,36,37],mouthLeft:[53],mouthLowerDownLeft:[51],mouthLowerDownRight:[52],mouthPressLeft:[38],mouthPressRight:[39],mouthPucker:[40,41],mouthRight:[54],mouthRollLower:[44,46],mouthRollUpper:[45,47],mouthShrugLower:[8],mouthShrugUpper:[9],mouthSmileLeft:[32],mouthSmileRight:[33],mouthStretchLeft:[42],mouthStretchRight:[43],mouthUpperUpLeft:[61],mouthUpperUpRight:[62],noseSneerLeft:[55],noseSneerRight:[56]}

export function mediapipeToOpenXR(face){
  const w = new Float32Array(68)
  if (!face) return w
  for (let i = 1; i < 52; i++){const t = MP_TO_OX[MP[i]]; if (!t) continue; const s = +face[i] || 0; for (const k of t) w[k] = Math.max(w[k], clamp01(s))}
  return w
}

function meanAt(w, ids){let s = 0; for (const i of ids) s += w[i] || 0; return ids.length ? s / ids.length : 0}
function maxAt(w, ids){let m = 0; for (const i of ids) m = Math.max(m, w[i] || 0); return m}

// Names a VRM, ARKit or OpenXR mesh might use, keyed by a normalized form.
export function aliasWeights(w){
  const m = new Map()
  const put = (name, v) => {const k = norm(name); if (!k) return; m.set(k, Math.max(m.get(k) || 0, clamp01(v)))}
  OPENXR_NAMES.forEach((n, i) => {put(n, w[i]); put(n.replace(/_l$/, 'Left').replace(/_r$/, 'Right').replace(/_([a-z])/g, (_, c) => c.toUpperCase()), w[i])})
  const ar = {
    browDownLeft: w[0], browDownRight: w[1], browInnerUp: maxAt(w, [22, 23]), browOuterUpLeft: w[57], browOuterUpRight: w[58],
    cheekPuff: maxAt(w, [2, 3]), cheekSquintLeft: w[4], cheekSquintRight: w[5],
    eyeBlinkLeft: w[12], eyeBlinkRight: w[13], eyeLookDownLeft: w[14], eyeLookDownRight: w[15],
    eyeLookInLeft: w[18], eyeLookInRight: w[17], eyeLookOutLeft: w[16], eyeLookOutRight: w[19], eyeLookUpLeft: w[20], eyeLookUpRight: w[21],
    eyeSquintLeft: w[28], eyeSquintRight: w[29], eyeWideLeft: w[59], eyeWideRight: w[60],
    jawForward: w[27], jawLeft: w[25], jawOpen: w[24], jawRight: w[26],
    mouthClose: w[50], mouthDimpleLeft: w[10], mouthDimpleRight: w[11], mouthFrownLeft: w[30], mouthFrownRight: w[31],
    mouthFunnel: meanAt(w, [34, 35, 36, 37]), mouthLeft: w[53], mouthLowerDownLeft: w[51], mouthLowerDownRight: w[52],
    mouthPressLeft: w[38], mouthPressRight: w[39], mouthPucker: meanAt(w, [40, 41]), mouthRight: w[54],
    mouthRollLower: meanAt(w, [44, 46]), mouthRollUpper: meanAt(w, [45, 47]), mouthShrugLower: w[8], mouthShrugUpper: w[9],
    mouthSmileLeft: w[32], mouthSmileRight: w[33], mouthStretchLeft: w[42], mouthStretchRight: w[43],
    mouthUpperUpLeft: w[61], mouthUpperUpRight: w[62], noseSneerLeft: w[55], noseSneerRight: w[56], tongueOut: w[63]
  }
  for (const [n, v] of Object.entries(ar)) put(n, v)
  const blink = maxAt(w, [12, 13]), joy = maxAt(w, [32, 33]), sad = maxAt(w, [30, 31]), jaw = w[24] || 0, wide = maxAt(w, [59, 60])
  for (const n of ['Blink', 'eyeBlink', 'blink']) put(n, blink)
  put('Blink_L', w[12]); put('Blink_R', w[13]); put('Joy', joy); put('Fun', joy); put('happy', joy); put('Sorrow', sad); put('sad', sad)
  put('Surprised', Math.max(jaw, wide)); put('A', jaw); put('aa', jaw); put('I', maxAt(w, [42, 43])); put('U', meanAt(w, [40, 41])); put('E', maxAt(w, [42, 43]) * 0.65 + jaw * 0.35); put('O', meanAt(w, [34, 35, 36, 37]))
  put('tongueOut', w[63]); put('tongue_out', w[63])
  return m
}
export function weightsForNames(openxr, names){
  const alias = aliasWeights(openxr), out = {}
  for (const n of names || []){const v = alias.get(norm(n)); if (v !== undefined) out[n] = v}
  return out
}

export function landmarksToOpenXR(pts, regions = GLR_REGIONS){
  const w = new Float32Array(68)
  const eyeClose = ids => {const h = spanOf(pts, ids, 1), x = spanOf(pts, ids, 0); if (x < 1e-4) return 0; return clamp01(1 - (h / x) / 0.42)}
  w[12] = eyeClose(regions.leftEye); w[13] = eyeClose(regions.rightEye)
  const up = centroid(pts, regions.upperLip), lo = centroid(pts, regions.lowerLip)
  if (up && lo){
    const gap = Math.abs(lo[1] - up[1]), width = Math.max(spanOf(pts, regions.upperLip.concat(regions.lowerLip), 0), 1e-3)
    w[24] = clamp01((gap / width - 0.08) / 0.7)
    const lips = regions.upperLip.concat(regions.lowerLip)
    let minX = Infinity, maxX = -Infinity, yAtMin = 0, yAtMax = 0
    for (const i of lips){const x = pts[i * 2], y = pts[i * 2 + 1]; if (x < minX){minX = x; yAtMin = y} if (x > maxX){maxX = x; yAtMax = y}}
    const midY = (up[1] + lo[1]) / 2, riseL = clamp01((midY - yAtMax) / (gap + width * 0.15 + 1e-3)), riseR = clamp01((midY - yAtMin) / (gap + width * 0.15 + 1e-3))
    // Image +x is the right side of the picture. With the face toward the camera
    // that side is the subject's left, which is lip_corner_puller_l.
    w[32] = riseL; w[33] = riseR
  }
  const brow = (ids, eyeIds, idx) => {
    const b = centroid(pts, ids), e = centroid(pts, eyeIds)
    if (!b || !e) return
    const dist = e[1] - b[1], eyeW = Math.max(spanOf(pts, eyeIds, 0), 1e-3)
    w[idx] = clamp01((dist / eyeW - 0.35) / 0.8)
    w[idx === 57 ? 0 : 1] = clamp01((0.22 - dist / eyeW) / 0.35)
  }
  brow(regions.leftBrow, regions.leftEye, 57); brow(regions.rightBrow, regions.rightEye, 58)
  const tg = centroid(pts, regions.tongue)
  if (tg && lo) w[63] = clamp01((tg[1] - lo[1]) / Math.max(spanOf(pts, regions.tongue, 1), spanOf(pts, regions.lowerLip, 0) * 0.25, 1e-3))
  return w
}

export function finalizeOpenXR(weights, opt = {}){
  const w = weights ? Float32Array.from(weights) : new Float32Array(68)
  if (w.length < 68){const n = new Float32Array(68); n.set(w); return finalizeOpenXR(n, opt)}
  if (opt.source === 'expression-mapper') for (const i of GAZE_INDEX) w[i] = 0
  for (let i = 0; i < 68; i++) w[i] = clamp01(w[i])
  if (gazeActive(w)) return w
  const gaze = opt.joints ? gazeFromJoints(opt.joints, opt.gazeLimit) : opt.landmarks ? gazeFromLandmarks(opt.landmarks, opt.regions || GLR_REGIONS, opt.neutral, opt.mirror) : opt.iris ? gazeFromIris(opt.iris, opt.mirror) : null
  return gaze ? applyGaze(w, gaze) : w
}

export function validateHead(meta){
  const errors = [], version = String(meta?.version ?? '').replace(/\0/g, ''), variant = String(meta?.variant ?? '').replace(/\0/g, '')
  if (!version.startsWith('4')) errors.push('GNM version must be 4.x.')
  if (variant !== 'openxr_head' && variant !== 'head') errors.push('Variant must be openxr_head or head.')
  const joints = (meta?.jointNames || meta?.joints || []).map(canonicalJoint)
  if (joints.length && (joints.length !== 4 || joints.some((n, i) => n !== JOINTS[i]))) errors.push('Joints must be neck, head, left_eye, right_eye.')
  else if (!joints.length && meta?.jointNames) errors.push('Joints must be neck, head, left_eye, right_eye.')
  const names = meta?.expressionNames
  const edim = meta?.expressionDim ?? names?.length
  if (variant === 'openxr_head' && edim != null && edim !== 68) errors.push('OpenXR head expression basis must have 68 shapes.')
  if (variant === 'head' && edim != null && edim !== PCA_DIM) errors.push('Full head expression basis must have 383 shapes.')
  if (variant === 'openxr_head' && names && [...names].some((n, i) => String(n) !== OPENXR_NAMES[i])) errors.push('OpenXR expression names are not in XrFaceParameterIndicesANDROID order.')
  const idim = meta?.identityDim ?? meta?.identityNames?.length
  if (variant === 'openxr_head' && idim != null && idim !== OPENXR_IDENTITY_DIM) errors.push('OpenXR head identity basis must have 126 components.')
  if (variant === 'head' && idim != null && idim !== FULL_IDENTITY_DIM) errors.push('Full head identity basis must have 253 components.')
  const parents = meta?.parents || meta?.jointParents
  if (parents && (parents.length !== 4 || parents[0] !== -1 || parents[1] !== 0 || parents[2] !== 1 || parents[3] !== 1)) errors.push('Joint parents must be -1, 0, 1, 1.')
  return {ok: !errors.length, errors, version, variant, expressionDim: edim ?? (variant === 'openxr_head' ? 68 : variant === 'head' ? PCA_DIM : 0), identityDim: idim ?? (variant === 'openxr_head' ? OPENXR_IDENTITY_DIM : variant === 'head' ? FULL_IDENTITY_DIM : 0), joints: joints.length ? joints : JOINTS.slice()}
}

export function neutralParameters(variant = 'openxr_head'){
  const open = variant !== 'head'
  return {identity: new Float32Array(open ? OPENXR_IDENTITY_DIM : FULL_IDENTITY_DIM), expression: new Float32Array(open ? 68 : PCA_DIM), rotations: new Float32Array(12), translation: new Float32Array(3), variant: open ? 'openxr_head' : 'head'}
}

function inflate(bytes){
  if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('This browser cannot inflate the GNM model.'))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Response(stream).arrayBuffer().then(b => new Uint8Array(b))
}
function parseNpy(u8){
  if (u8[0] !== 0x93 || u8[1] !== 0x4e) throw new Error('Not a NumPy array.')
  const major = u8[6], dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength)
  const hlen = major >= 2 ? dv.getUint32(8, true) : dv.getUint16(8, true)
  const start = major >= 2 ? 12 : 10
  const header = new TextDecoder().decode(u8.subarray(start, start + hlen))
  const descr = /'descr':\s*'([^']+)'/.exec(header)[1]
  const shape = [...(/'shape':\s*\(([^)]*)\)/.exec(header)[1].matchAll(/\d+/g))].map(m => +m[0])
  let data = u8.subarray(start + hlen)
  if (data.byteOffset % 4) data = data.slice()
  const n = shape.reduce((a, b) => a * b, 1) || 1
  if (descr === '<f4' || descr === '|f4') return {shape, data: new Float32Array(data.buffer, data.byteOffset, n)}
  if (descr === '<f8') return {shape, data: new Float64Array(data.buffer, data.byteOffset, n)}
  if (descr === '<i4') return {shape, data: new Int32Array(data.buffer, data.byteOffset, n)}
  if (descr === '<i8') return {shape, data: new BigInt64Array(data.buffer, data.byteOffset, n)}
  const uni = /^[<|]U(\d+)$/.exec(descr)
  if (uni){
    const chars = +uni[1], idv = new DataView(data.buffer, data.byteOffset, data.byteLength), out = []
    for (let i = 0; i < n; i++){let s = ''; for (let c = 0; c < chars; c++){const cp = idv.getUint32((i * chars + c) * 4, true); if (!cp) break; s += String.fromCodePoint(cp)} out.push(s)}
    return {shape, data: shape.length ? out : out[0]}
  }
  throw new Error('Unsupported array type ' + descr)
}
async function unzip(u8){
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), files = {}, dec = new TextDecoder()
  let p = 0
  while (p + 30 <= u8.length && dv.getUint32(p, true) === 0x04034b50){
    const method = dv.getUint16(p + 8, true), comp = dv.getUint32(p + 18, true), nameLen = dv.getUint16(p + 26, true), extra = dv.getUint16(p + 28, true)
    const name = dec.decode(u8.subarray(p + 30, p + 30 + nameLen)), data = u8.subarray(p + 30 + nameLen + extra, p + 30 + nameLen + extra + comp)
    files[name.replace(/\.npy$/, '')] = method === 0 ? data : method === 8 ? await inflate(data) : null
    p += 30 + nameLen + extra + comp
  }
  return files
}
const NEED = ['version', 'variant', 'joint_names', 'expression_names', 'identity_names', 'template_vertex_positions', 'template_joint_positions', 'joint_parent_indices', 'expression_basis', 'skinning_weights', 'triangles', 'vertex_group_names', 'vertex_groups']
export async function parseGnmNpz(buffer){
  const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  const files = await unzip(u8), out = {}
  for (const k of NEED){if (!files[k]) continue; const a = parseNpy(files[k]); out[k] = a.data; out[k + 'Shape'] = a.shape}
  if (!out.version) throw new Error('This file is not a GNM head model.')
  const meta = validateHead({version: out.version, variant: out.variant, jointNames: out.joint_names, expressionNames: out.expression_names, expressionDim: out.expression_names?.length, identityNames: out.identity_names, identityDim: out.identity_names?.length, parents: out.joint_parent_indices ? [...out.joint_parent_indices] : null})
  return {...out, meta}
}

const LIFT = 1.273
export function buildOpenXRHeadGlb(model){
  const pos = model.positions || model.template_vertex_positions
  const V = (pos.length / 3) | 0
  const tri = model.triangles
  const F = (tri.length / 3) | 0
  const names = model.expressionNames || OPENXR_NAMES
  const E = model.expression ? model.expression.length / (V * 3) : 0
  const lifted = new Float32Array(pos.length)
  for (let i = 0; i < V; i++){lifted[i * 3] = pos[i * 3]; lifted[i * 3 + 1] = pos[i * 3 + 1] + LIFT; lifted[i * 3 + 2] = pos[i * 3 + 2]}
  const normals = new Float32Array(V * 3)
  for (let f = 0; f < F; f++){
    const a = tri[f * 3], b = tri[f * 3 + 1], c = tri[f * 3 + 2]
    const ax = lifted[a * 3], ay = lifted[a * 3 + 1], az = lifted[a * 3 + 2]
    const ux = lifted[b * 3] - ax, uy = lifted[b * 3 + 1] - ay, uz = lifted[b * 3 + 2] - az
    const vx = lifted[c * 3] - ax, vy = lifted[c * 3 + 1] - ay, vz = lifted[c * 3 + 2] - az
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    for (const q of [a, b, c]){normals[q * 3] += nx; normals[q * 3 + 1] += ny; normals[q * 3 + 2] += nz}
  }
  for (let i = 0; i < V; i++){const x = normals[i * 3], y = normals[i * 3 + 1], z = normals[i * 3 + 2], l = Math.hypot(x, y, z) || 1; normals[i * 3] = x / l; normals[i * 3 + 1] = y / l; normals[i * 3 + 2] = z / l}
  const jp = model.jointPositions || model.template_joint_positions || new Float32Array([0, 0.134, 0, 0, 0.21, 0.02, 0.031, 0.303, 0.099, -0.031, 0.303, 0.099])
  const world = {
    hips: [0, 0.92, 0], spine: [0, 1.06, 0], chest: [0, 1.22, 0], upper_chest: [0, 1.36, 0],
    neck: [jp[0], jp[1] + LIFT, jp[2]], head: [jp[3], jp[4] + LIFT, jp[5]],
    left_eye: [jp[6], jp[7] + LIFT, jp[8]], right_eye: [jp[9], jp[10] + LIFT, jp[11]],
    left_shoulder: [0.06, 1.42, 0], left_upper_arm: [0.22, 1.42, 0], left_lower_arm: [0.48, 1.42, 0], left_hand: [0.72, 1.42, 0],
    right_shoulder: [-0.06, 1.42, 0], right_upper_arm: [-0.22, 1.42, 0], right_lower_arm: [-0.48, 1.42, 0], right_hand: [-0.72, 1.42, 0]
  }
  const order = ['hips', 'spine', 'chest', 'upper_chest', 'neck', 'head', 'left_eye', 'right_eye', 'left_shoulder', 'left_upper_arm', 'left_lower_arm', 'left_hand', 'right_shoulder', 'right_upper_arm', 'right_lower_arm', 'right_hand']
  const parent = {hips: -1, spine: 0, chest: 1, upper_chest: 2, neck: 3, head: 4, left_eye: 5, right_eye: 5, left_shoulder: 3, left_upper_arm: 8, left_lower_arm: 9, left_hand: 10, right_shoulder: 3, right_upper_arm: 12, right_lower_arm: 13, right_hand: 14}
  const skinOf = {neck: 4, head: 5, left_eye: 6, right_eye: 7}
  const sw = model.skinning_weights
  const joints = new Uint16Array(V * 4), weights = new Float32Array(V * 4)
  for (let v = 0; v < V; v++){
    const ww = sw ? [sw[v], sw[V + v], sw[2 * V + v], sw[3 * V + v]] : [0, 1, 0, 0]
    // npz skinning is (4, V) C order, so joint j vertex v is at j*V+v. Also accept (V, 4).
    const row = sw && sw.length === V * 4 ? (model.skinningOrder === 'vertex' ? [sw[v * 4], sw[v * 4 + 1], sw[v * 4 + 2], sw[v * 4 + 3]] : [sw[v], sw[V + v], sw[2 * V + v], sw[3 * V + v]]) : ww
    joints.set([skinOf.neck, skinOf.head, skinOf.left_eye, skinOf.right_eye], v * 4)
    weights.set(row, v * 4)
  }
  const gnames = model.vertex_group_names || [], gdata = model.vertex_groups, gcount = gnames.length
  const gindex = n => gnames.indexOf(n)
  const gw = (name, v) => {const i = gindex(name); return i < 0 || !gdata ? 0 : gdata[i * V + v]}
  const part = v => gw('tongue', v) > 0.5 ? 3 : (gw('teeth', v) > 0.5 || gw('gums', v) > 0.5 || gw('upper_teeth_and_gums', v) > 0.5 || gw('lower_teeth_and_gums', v) > 0.5) ? 2 : (gw('eyes', v) > 0.5 || gw('eye_exteriors', v) > 0.5 || gw('eye_interiors', v) > 0.5) ? 1 : 0
  const buckets = [[], [], [], []]
  for (let f = 0; f < F; f++){const a = tri[f * 3], b = tri[f * 3 + 1], c = tri[f * 3 + 2]; buckets[Math.max(part(a), part(b), part(c))].push(a, b, c)}
  if (!buckets.some(b => b.length)) buckets[0] = [...tri]
  const idxType = V > 65535 ? Uint32Array : Uint16Array
  const indices = buckets.map(b => idxType.from(b))
  const chunks = [lifted, normals, joints, weights]
  for (let e = 0; e < E; e++) chunks.push(model.expression.subarray(e * V * 3, (e + 1) * V * 3))
  for (const ix of indices) chunks.push(ix)
  const ibm = new Float32Array(order.length * 16)
  order.forEach((n, i) => {const p = world[n]; ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1], i * 16)})
  const spanPos = new Float32Array([0, 0, 0, 0.001, 0, 0, 0, 1.7, 0, 0.001, 1.7, 0])
  const spanIdx = new Uint16Array([0, 1, 2, 2, 1, 3])
  chunks.push(ibm, spanPos, spanIdx)
  let bytes = 0
  const views = chunks.map(c => {const align = bytes + 3 & ~3; bytes = align + c.byteLength; return {off: align, len: c.byteLength, c}})
  const bin = new Uint8Array(bytes)
  views.forEach(v => bin.set(new Uint8Array(v.c.buffer, v.c.byteOffset, v.c.byteLength), v.off))
  const bufViews = views.map(v => ({buffer: 0, byteOffset: v.off, byteLength: v.len}))
  const acc = []
  // min/max for positions
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < V; i++) for (let k = 0; k < 3; k++){mn[k] = Math.min(mn[k], lifted[i * 3 + k]); mx[k] = Math.max(mx[k], lifted[i * 3 + k])}
  acc.push({bufferView: 0, componentType: 5126, count: V, type: 'VEC3', min: mn, max: mx})
  acc.push({bufferView: 1, componentType: 5126, count: V, type: 'VEC3'})
  acc.push({bufferView: 2, componentType: 5123, count: V, type: 'VEC4'})
  acc.push({bufferView: 3, componentType: 5126, count: V, type: 'VEC4'})
  const morphAcc = []
  for (let e = 0; e < E; e++){morphAcc.push(acc.length); acc.push({bufferView: 4 + e, componentType: 5126, count: V, type: 'VEC3'})}
  const indexAcc = indices.map((ix, p) => {const i = acc.length; acc.push({bufferView: 4 + E + p, componentType: ix.BYTES_PER_ELEMENT === 4 ? 5125 : 5123, count: ix.length, type: 'SCALAR'}); return i})
  const ibmView = 4 + E + indices.length
  acc.push({bufferView: ibmView, componentType: 5126, count: order.length, type: 'MAT4'})
  const ibmAcc = acc.length - 1
  acc.push({bufferView: ibmView + 1, componentType: 5126, count: 4, type: 'VEC3', min: [0, 0, 0], max: [0.001, 1.7, 0]})
  acc.push({bufferView: ibmView + 2, componentType: 5123, count: 6, type: 'SCALAR'})
  const spanPosAcc = acc.length - 2, spanIdxAcc = acc.length - 1
  const prim = (p, material) => indices[p].length ? {attributes: {POSITION: 0, NORMAL: 1, JOINTS_0: 2, WEIGHTS_0: 3}, indices: indexAcc[p], material, ...(E ? {targets: morphAcc.map(a => ({POSITION: a}))} : {})} : null
  const materials = [{name: 'skin', pbrMetallicRoughness: {baseColorFactor: [0.77, 0.55, 0.44, 1], metallicFactor: 0, roughnessFactor: 0.55}}, {name: 'eyes', pbrMetallicRoughness: {baseColorFactor: [0.93, 0.93, 0.95, 1], metallicFactor: 0, roughnessFactor: 0.12}}, {name: 'teeth', pbrMetallicRoughness: {baseColorFactor: [0.93, 0.9, 0.86, 1], metallicFactor: 0, roughnessFactor: 0.32}}, {name: 'tongue', pbrMetallicRoughness: {baseColorFactor: [0.74, 0.36, 0.4, 1], metallicFactor: 0, roughnessFactor: 0.42}}]
  const mesh = {name: 'gnm_openxr_head', primitives: [0, 1, 2, 3].map(p => prim(p, p)).filter(Boolean), extras: {targetNames: names.slice(0, E)}}
  const nodes = order.map(n => {const i = order.indexOf(n), par = parent[n], pw = par < 0 ? [0, 0, 0] : world[order[par]], w = world[n]; const node = {name: n, translation: [w[0] - pw[0], w[1] - pw[1], w[2] - pw[2]]}; const kids = order.map((c, k) => parent[c] === i ? k : -1).filter(k => k >= 0); if (kids.length) node.children = kids; return node})
  nodes.push({name: 'gnm_head_mesh', mesh: 0, skin: 0}, {name: 'span', mesh: 1})
  nodes[0].children = (nodes[0].children || []).concat([nodes.length - 2, nodes.length - 1])
  const spanMesh = {name: 'span', primitives: [{attributes: {POSITION: spanPosAcc}, indices: spanIdxAcc, material: 4}]}
  materials.push({name: 'span', pbrMetallicRoughness: {baseColorFactor: [0, 0, 0, 0], metallicFactor: 0, roughnessFactor: 1}, alphaMode: 'BLEND'})
  const json = {asset: {version: '2.0', generator: 'amni-companion gnm-v4', extras: {gnm: 'openxr-head', source: 'google/gnm-v4', license: 'Apache-2.0'}}, scene: 0, scenes: [{nodes: [0]}], nodes, skins: [{joints: order.map((_, i) => i), inverseBindMatrices: ibmAcc, name: 'gnm'}], meshes: [mesh, spanMesh], materials, buffers: [{byteLength: bin.length}], bufferViews: bufViews, accessors: acc}
  const js = new TextEncoder().encode(JSON.stringify(json)), jl = js.length + 3 & ~3, bl = bin.length + 3 & ~3
  const out = new Uint8Array(12 + 8 + jl + 8 + bl), dv = new DataView(out.buffer)
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true)
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true); out.fill(32, 20, 20 + jl); out.set(js, 20)
  const b0 = 20 + jl; dv.setUint32(b0, bl, true); dv.setUint32(b0 + 4, 0x004e4942, true); out.set(bin, b0 + 8)
  return out.buffer
}

export function classifyTflite(model){
  const t = model.tensors[model.inputs[0]]
  const s = t?.shape || []
  if (s[1] === 383) return 'mapper'
  if (s[1] === 448 && s[2] === 448) return 'glr'
  if (s[1] === 252 && s[2] === 252) return 'gmr'
  return 'unknown'
}

export class GnmPipeline {
  constructor(){this.mapper = null; this.head = null; this.glr = null; this.gmr = null; this.urls = {head: SOURCES.head.url, mapper: SOURCES.mapper.url, glr: SOURCES.glr.url, gmr: SOURCES.gmr.url}}
  get ready(){return !!(this.mapper || this.head)}
  loadMapper(buffer){
    const model = loadTflite(buffer), kind = classifyTflite(model)
    if (kind !== 'mapper') throw new Error('That file is not the GNM v4 OpenXR expression mapper.')
    this.mapper = model
    return {ok: true, kind}
  }
  noteAsset(kind, buffer){
    if (!buffer) return {ok: false, reason: 'assets-not-loaded'}
    try {
      if (kind === 'mapper') return this.loadMapper(buffer)
      if (kind === 'head') return {ok: true, pending: 'parse'}
      const model = loadTflite(buffer), found = classifyTflite(model)
      if (found === 'glr') this.glr = {stored: true, runnable: false, bytes: buffer.byteLength || buffer.length}
      else if (found === 'gmr') this.gmr = {stored: true, runnable: false, bytes: buffer.byteLength || buffer.length}
      else if (found === 'mapper') return this.loadMapper(buffer)
      else return {ok: false, reason: 'unrecognized'}
      return {ok: true, kind: found, runnable: false}
    } catch (e) {return {ok: false, reason: e.message}}
  }
  async loadHead(buffer){
    const parsed = await parseGnmNpz(buffer)
    if (!parsed.meta.ok) throw new Error(parsed.meta.errors[0] || 'Not a GNM v4 head.')
    this.head = parsed
    return parsed
  }
  glb(){
    if (!this.head?.template_vertex_positions) throw new Error('The GNM OpenXR head is not loaded yet.')
    const h = this.head
    return buildOpenXRHeadGlb({positions: h.template_vertex_positions, triangles: h.triangles, expression: h.expression_basis, expressionNames: h.expression_names, skinning_weights: h.skinning_weights, jointPositions: h.template_joint_positions, vertex_group_names: h.vertex_group_names, vertex_groups: h.vertex_groups})
  }
  drive(input = {}){
    const has = !!(this.mapper || input.landmarks || input.mediapipe || input.openxr || (input.pca && input.pca.length === PCA_DIM && this.mapper))
    if (!has) return {ready: false, weights: null, reason: 'assets-not-loaded', source: 'none'}
    let weights = null, source = 'none'
    try {
      if (input.pca && input.pca.length === PCA_DIM && this.mapper){weights = runExpressionMapper(this.mapper, input.pca); source = 'expression-mapper'}
      else if (input.openxr && input.openxr.length >= 68){weights = Float32Array.from(input.openxr.slice(0, 68)); source = 'openxr'}
      else if (input.landmarks && input.landmarks.length >= GLR_LANDMARKS * 2){weights = landmarksToOpenXR(input.landmarks, input.regions || GLR_REGIONS); source = 'glr-landmarks'}
      else if (input.mediapipe){weights = mediapipeToOpenXR(input.mediapipe); source = 'mediapipe-fallback'}
      else if (input.pca && !this.mapper) return {ready: false, weights: null, reason: 'assets-not-loaded', source: 'none'}
    } catch (e) {return {ready: false, weights: null, reason: e.message, source: 'none'}}
    if (!weights) return {ready: false, weights: null, reason: 'assets-not-loaded', source: 'none'}
    const gazeFrom = source === 'expression-mapper' || source === 'glr-landmarks' ? 'fallback' : source
    weights = finalizeOpenXR(weights, {source, joints: input.joints, landmarks: source === 'glr-landmarks' ? null : input.landmarks, regions: input.regions, neutral: input.neutral, iris: input.iris, mirror: input.mirror, gazeLimit: input.gazeLimit})
    return {ready: true, weights, source, gaze: gazeFrom, names: weightsForNames(weights, input.names)}
  }
}

export async function sha256Hex(buffer){
  const bytes = buffer instanceof ArrayBuffer ? buffer : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
  const dig = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(dig)].map(b => b.toString(16).padStart(2, '0')).join('')
}
