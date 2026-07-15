import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import { Quaternion, Vector3 } from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { GrabContext } from './GrabContext'
import type { GrabContextValue, GrabRegistryEntry } from './GrabContext'
import { readLocalGripWorldPose } from './readLocalGripWorldPose'
import type { GrabPose, Hand } from './types'

export interface XRGrabProviderProps {
  /** 手のグリップから掴める対象までの最大距離（m）。既定 0.45（腕を伸ばして届く範囲の目安） */
  grabRadius?: number
  children: ReactNode
}

interface HeldRef {
  id: string
  viaGrip: boolean
}

const HANDS: Hand[] = ['left', 'right']

// ---- 使い回しの一時オブジェクト ----
const _grabPos = new Vector3()
const _grabQuat = new Quaternion()
const _scanPos = new Vector3()

/**
 * VRグリップでの掴み機構を配下のuseGrabbableへ提供するコンテキスト。
 * squeezestart/squeezeendのセッションバインドと、フレームごとの
 * 「一番近い掴める対象」スキャンをここで一括して担う。
 */
export function XRGrabProvider({ grabRadius = 0.45, children }: XRGrabProviderProps) {
  const gl = useThree((s) => s.gl)
  const registry = useRef(new Map<string, GrabRegistryEntry>())
  const heldBy = useRef<Record<Hand, HeldRef | null>>({ left: null, right: null })
  /** squeezestartが起きたがまだ手の姿勢を読んでいない手の集合（次フレームで解決） */
  const pendingHands = useRef(new Set<Hand>())

  const register = useCallback((id: string, entry: GrabRegistryEntry) => {
    registry.current.set(id, entry)
  }, [])

  const unregister = useCallback((id: string) => {
    registry.current.delete(id)
    // 保持中に登録解除された場合、その手の参照も掃除する
    // （放置するとその手が二度と何も掴めなくなる）
    for (const hand of HANDS) {
      if (heldBy.current[hand]?.id === id) heldBy.current[hand] = null
    }
  }, [])

  const requestGrab = useCallback(
    (id: string, hand: Hand, viaGrip: boolean, handPos?: Vector3, handQuat?: Quaternion) => {
      const entry = registry.current.get(id)
      if (!entry || !entry.isFree()) return
      const current = heldBy.current[hand]
      if (current && current.id !== id) {
        // 同じ手での持ち替え: いま持っている物はその場に置く。反対の手は持ったまま
        registry.current.get(current.id)?.endHold()
      }
      heldBy.current[hand] = { id, viaGrip }
      entry.beginHold(hand, viaGrip, handPos, handQuat)
    },
    [],
  )

  const requestDrop = useCallback((id: string, pose?: GrabPose | null) => {
    const entry = registry.current.get(id)
    for (const hand of HANDS) {
      if (heldBy.current[hand]?.id === id) heldBy.current[hand] = null
    }
    entry?.endHold(pose)
  }, [])

  // squeezestart/squeezeendのセッションバインド（グリップ=掴む/離す意図。トリガーselectはアプリ側の関心事）
  useEffect(() => {
    const handOf = (e: XRInputSourceEvent): Hand | null =>
      e.inputSource.handedness === 'left' ? 'left' : e.inputSource.handedness === 'right' ? 'right' : null

    const onSqueezeStart = (e: XRInputSourceEvent) => {
      const h = handOf(e)
      if (!h) return
      const held = heldBy.current[h]
      if (held === null) {
        pendingHands.current.add(h)
      } else {
        // レイ取り(sticky)の対象を握り直したらグリップ持ちに昇格＝離すと置けるように
        held.viaGrip = true
      }
    }
    const onSqueezeEnd = (e: XRInputSourceEvent) => {
      const h = handOf(e)
      if (!h) return
      const held = heldBy.current[h]
      if (held !== null && held.viaGrip) {
        requestDrop(held.id)
      }
    }

    let boundSession: XRSession | null = null
    const bindSession = () => {
      const session = gl.xr.getSession()
      if (!session || session === boundSession) return
      boundSession = session
      session.addEventListener('squeezestart', onSqueezeStart)
      session.addEventListener('squeezeend', onSqueezeEnd)
    }
    const unbindSession = () => {
      if (!boundSession) return
      boundSession.removeEventListener('squeezestart', onSqueezeStart)
      boundSession.removeEventListener('squeezeend', onSqueezeEnd)
      boundSession = null
      pendingHands.current.clear()
    }
    gl.xr.addEventListener('sessionstart', bindSession)
    gl.xr.addEventListener('sessionend', unbindSession)
    bindSession()

    return () => {
      gl.xr.removeEventListener('sessionstart', bindSession)
      gl.xr.removeEventListener('sessionend', unbindSession)
      unbindSession()
    }
  }, [gl, requestDrop])

  // グリップ掴み解決: squeezestartの次のフレームで手の位置を取り、届く範囲の一番近い空き対象を掴む。
  // 手ごとに順番に処理するので、両手が同一フレームでsqueezeしても後の手は先の手が掴んだ物を
  // 正しく「空きなし」として見る（早い者勝ちが自然に成立する）
  useFrame(() => {
    if (pendingHands.current.size === 0) return
    for (const hand of pendingHands.current) {
      if (!readLocalGripWorldPose(gl, hand, _grabPos, _grabQuat)) continue
      let bestId: string | null = null
      let bestD = grabRadius
      for (const [id, entry] of registry.current) {
        if (!entry.isFree()) continue
        entry.worldPosition(_scanPos)
        const d = _scanPos.distanceTo(_grabPos)
        if (d < bestD) {
          bestD = d
          bestId = id
        }
      }
      if (bestId) requestGrab(bestId, hand, true, _grabPos, _grabQuat)
    }
    pendingHands.current.clear()
  })

  const value = useMemo<GrabContextValue>(
    () => ({ grabRadius, register, unregister, requestGrab, requestDrop }),
    [grabRadius, register, unregister, requestGrab, requestDrop],
  )

  return <GrabContext.Provider value={value}>{children}</GrabContext.Provider>
}
