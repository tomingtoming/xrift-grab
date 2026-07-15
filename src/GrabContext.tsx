import { createContext, useContext } from 'react'
import type { Quaternion, Vector3 } from 'three'
import type { GrabPose, Hand } from './types'

/**
 * useGrabbableが<XRGrabProvider>へ登録する、個々の掴める対象の実装。
 * パッケージ内部専用（index.tsからは再exportしない）。
 */
export interface GrabRegistryEntry {
  isFree: () => boolean
  /** 近接スキャン用の掴みポイント（ワールド座標） */
  worldPosition: (out: Vector3) => void
  /** グリップ経由(viaGrip=true, handPos/handQuat必須)またはクリック経由(false)で保持開始 */
  beginHold: (hand: Hand, viaGrip: boolean, handPos?: Vector3, handQuat?: Quaternion) => void
  /** 保持終了。pose省略=その場に置く／null=ホームへ戻す */
  endHold: (pose?: GrabPose | null) => void
}

export interface GrabContextValue {
  grabRadius: number
  register: (id: string, entry: GrabRegistryEntry) => void
  unregister: (id: string) => void
  requestGrab: (id: string, hand: Hand, viaGrip: boolean, handPos?: Vector3, handQuat?: Quaternion) => void
  requestDrop: (id: string, pose?: GrabPose | null) => void
}

export const GrabContext = createContext<GrabContextValue | null>(null)

export function useGrabContext(): GrabContextValue {
  const ctx = useContext(GrabContext)
  if (!ctx) throw new Error('xrift-grab: useGrabbable must be used within <XRGrabProvider>')
  return ctx
}
