import { useCallback, useEffect, useRef, useState } from 'react'
import { Quaternion, Vector3 } from 'three'
import { useThree } from '@react-three/fiber'
import { useGrabContext } from './GrabContext'
import type { GrabRegistryEntry } from './GrabContext'
import { readLocalGripWorldPose } from './readLocalGripWorldPose'
import type { GrabPose, Hand } from './types'

export interface UseGrabbableOptions {
  /** <XRGrabProvider>スコープ内で一意なid */
  id: string
  /**
   * 誰からでも掴める状態か。既定は「ローカルで保持されていない」のみで判定。
   * マルチプレイで「他人が持っている」を扱うアプリは、ネットワーク同期state経由で必ず上書きすること
   * （このライブラリは「なぜ掴めないか」を一切知らない）
   */
  isFree?: () => boolean
  /**
   * 近接スキャン専用の掴みポイント（ワールド座標）。省略時はworldPoseの位置成分を使う
   * （掴みポイントと姿勢アンカーが同じ対象なら省略でよい）
   */
  worldPosition?: (out: Vector3) => void
  /**
   * 対象の現在のワールド姿勢。グリップ経由の掴みで、握った瞬間の相対姿勢
   * （＝どの向きで掴んでも保持される）を計算するために使う
   */
  worldPose: (outPos: Vector3, outQuat: Quaternion) => void
  /** クリック等グリップ以外で掴んだときに使う既定オフセット。省略時は手の位置そのまま(identity回転) */
  defaultOffset?: { position: Vector3; quaternion: Quaternion }
  onGrabStart?: (hand: Hand, viaGrip: boolean) => void
  /** pose省略=その場に置いた（グリップ解放）／null=呼び出し側が明示的にホームへ戻した */
  onDrop?: (pose: GrabPose | null) => void
}

export interface GrabbableHandle {
  isHeld: boolean
  heldHand: Hand | null
  /**
   * ローカルで保持中かつ今フレームの生グリップ姿勢が取れた場合のみtrueを返し、
   * outPos/outQuatへ「握った瞬間のオフセットを適用した現在のワールド姿勢」を書く。
   * falseの場合(未保持・ハンドトラッキングのみ・XRフレーム未取得・リモート保持者等)は
   * 呼び出し側が自前のフォールバック姿勢を用意すること
   */
  getAttachedPose: (outPos: Vector3, outQuat: Quaternion) => boolean
  /** 自前のフォールバック姿勢を描画したフレームで呼ぶ。drop()の既定姿勢を最新に保つ */
  reportFallbackPose: (position: Vector3, quaternion: Quaternion) => void
  /** クリック/レイキャスト等、グリップ以外の手段で取る */
  grabViaClick: (hand?: Hand) => void
  /** 保持終了。省略=その場に置く／null=ホームへ戻す */
  drop: (pose?: GrabPose | null) => void
}

// ---- 使い回しの一時オブジェクト ----
const _p = new Vector3()
const _q = new Quaternion()
const _invQ = new Quaternion()
const _handP = new Vector3()
const _handQ = new Quaternion()
const _scratchQ = new Quaternion()

export function useGrabbable(options: UseGrabbableOptions): GrabbableHandle {
  const ctx = useGrabContext()
  const gl = useThree((s) => s.gl)
  const { id } = options

  // 毎レンダーで参照が変わっても登録し直さないよう、最新のoptionsはrefで保持
  const optsRef = useRef(options)
  optsRef.current = options

  const [isHeld, setIsHeld] = useState(false)
  const [heldHand, setHeldHand] = useState<Hand | null>(null)
  const heldHandRef = useRef<Hand | null>(null)
  const offPRef = useRef(new Vector3())
  const offQRef = useRef(new Quaternion())
  const lastPosRef = useRef(new Vector3())
  const lastQuatRef = useRef(new Quaternion())

  const isFreeForScan = useCallback(() => {
    const f = optsRef.current.isFree
    return f ? f() : heldHandRef.current === null
  }, [])

  const worldPositionForScan = useCallback((out: Vector3) => {
    const wp = optsRef.current.worldPosition
    if (wp) {
      wp(out)
    } else {
      optsRef.current.worldPose(out, _scratchQ)
    }
  }, [])

  const beginHold = useCallback(
    (hand: Hand, viaGrip: boolean, handPos?: Vector3, handQuat?: Quaternion) => {
      if (viaGrip && handPos && handQuat) {
        optsRef.current.worldPose(_p, _q)
        _invQ.copy(handQuat).invert()
        offQRef.current.copy(_invQ).multiply(_q)
        offPRef.current.copy(_p).sub(handPos).applyQuaternion(_invQ)
      } else {
        const d = optsRef.current.defaultOffset
        if (d) {
          offPRef.current.copy(d.position)
          offQRef.current.copy(d.quaternion)
        } else {
          offPRef.current.set(0, 0, 0)
          offQRef.current.identity()
        }
      }
      heldHandRef.current = hand
      setIsHeld(true)
      setHeldHand(hand)
      optsRef.current.onGrabStart?.(hand, viaGrip)
    },
    [],
  )

  const endHold = useCallback((pose?: GrabPose | null) => {
    if (heldHandRef.current === null) return
    heldHandRef.current = null
    setIsHeld(false)
    setHeldHand(null)
    if (pose === null) {
      optsRef.current.onDrop?.(null)
    } else if (pose) {
      optsRef.current.onDrop?.(pose)
    } else {
      optsRef.current.onDrop?.({ position: lastPosRef.current.clone(), quaternion: lastQuatRef.current.clone() })
    }
  }, [])

  useEffect(() => {
    const entry: GrabRegistryEntry = {
      isFree: isFreeForScan,
      worldPosition: worldPositionForScan,
      beginHold,
      endHold,
    }
    ctx.register(id, entry)
    return () => ctx.unregister(id)
  }, [ctx, id, isFreeForScan, worldPositionForScan, beginHold, endHold])

  const getAttachedPose = useCallback(
    (outPos: Vector3, outQuat: Quaternion): boolean => {
      const hand = heldHandRef.current
      if (hand === null) return false
      if (!readLocalGripWorldPose(gl, hand, _handP, _handQ)) return false
      outQuat.copy(_handQ).multiply(offQRef.current)
      outPos.copy(offPRef.current).applyQuaternion(_handQ).add(_handP)
      lastPosRef.current.copy(outPos)
      lastQuatRef.current.copy(outQuat)
      return true
    },
    [gl],
  )

  const reportFallbackPose = useCallback((position: Vector3, quaternion: Quaternion) => {
    if (heldHandRef.current === null) return
    lastPosRef.current.copy(position)
    lastQuatRef.current.copy(quaternion)
  }, [])

  const grabViaClick = useCallback(
    (hand: Hand = 'right') => {
      ctx.requestGrab(id, hand, false)
    },
    [ctx, id],
  )

  return { isHeld, heldHand, getAttachedPose, reportFallbackPose, grabViaClick, drop: endHold }
}
