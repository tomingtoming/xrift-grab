import type { Quaternion, Vector3 } from 'three'

export type Hand = 'left' | 'right'

export interface GrabPose {
  position: Vector3
  quaternion: Quaternion
}
