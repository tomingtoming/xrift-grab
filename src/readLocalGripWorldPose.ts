import { Matrix4, Vector3 } from 'three'
import type { Quaternion, WebGLRenderer } from 'three'
import type { Hand } from './types'

// ---- 使い回しの一時オブジェクト ----
const _mHead = new Matrix4()
const _mGrip = new Matrix4()
const _mRig = new Matrix4()
const _mOut = new Matrix4()
const _mScale = new Vector3()

/**
 * WebXRコントローラの生グリップ姿勢を現在のXRFrameから直接取り、
 * XR参照空間から three.js のワールド座標系へ変換する。
 *
 * 同期データ経由（アバター相対→ワールド推定変換）は本番だと当てにならないことがある
 * （実測: 持ち物があらぬ座標へ飛ぶ）ため、ローカルの自分の手はレンダラの一次情報から
 * 毎フレーム直接求めること。座標系: gripはXR参照空間 → rig = headWorld × headLocal⁻¹ で
 * 世界系へ持ち上げる。
 *
 * 注意（本番で踏んだ実バグ）: ホストアプリがXRオリジン(カメラリグ)をアバター身長比などで
 * scaleしていることがある。この場合rigに一様スケールが混入し、
 * `Matrix4.setFromRotationMatrix` は無スケール前提のため回転が歪む
 * （位置は正しいので気づきにくい＝症状は「握った手の回転に持ち物の向きが正しく追従しない」）。
 * 必ず `decompose()` でスケール成分を捨てた単位quaternionを取ること。
 *
 * @returns 非presenting・XRFrame/参照空間が無い・該当handednessの入力ソースが無い・
 *   pose解決不能のいずれかでfalse（outPos/outQuatは書き換えない）。
 */
export function readLocalGripWorldPose(
  gl: WebGLRenderer,
  hand: Hand,
  outPos: Vector3,
  outQuat: Quaternion,
): boolean {
  const xr = gl.xr
  if (!xr.isPresenting) return false
  const session = xr.getSession()
  if (!session) return false
  const frame = xr.getFrame()
  const refSpace = xr.getReferenceSpace()
  if (!frame || !refSpace) return false
  const viewerPose = frame.getViewerPose(refSpace)
  if (!viewerPose) return false
  let src: XRInputSource | null = null
  for (const s of session.inputSources) {
    if (s.handedness === hand && (s.gripSpace || s.targetRaySpace)) {
      src = s
      break
    }
  }
  if (!src) return false
  const space = src.gripSpace ?? src.targetRaySpace
  const pose = frame.getPose(space, refSpace)
  if (!pose) return false
  _mHead.fromArray(Array.from(viewerPose.transform.matrix))
  _mGrip.fromArray(Array.from(pose.transform.matrix))
  // three側のXRカメラのmatrixWorldは頭のワールド姿勢（rig合成済み）
  const headWorld = xr.getCamera().matrixWorld
  _mRig.copy(headWorld).multiply(_mHead.invert())
  _mOut.copy(_mRig).multiply(_mGrip)
  _mOut.decompose(outPos, outQuat, _mScale)
  return true
}
