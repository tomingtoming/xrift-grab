/**
 * 開発環境用エントリーポイント — xrift-grabの掴み機構を単体で動作確認するための
 * 最小ハーネス（本番ビルドには含まれない）。@xrift/world-componentsには一切依存しない
 * ＝これ自体が「本当にXRift非依存」であることの実証を兼ねる。
 *
 * マウスクリックでのクリック取得、VRヘッドセット(またはiwerエミュレータ)でのグリップ取得の
 * 両方を、箱と球の2つのテスト対象で試せる（両手同時掴みの確認用に2つ用意している）。
 */
import { useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import type { Group } from 'three'
import { Quaternion, Vector3 } from 'three'
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js'
import { XRGrabProvider, useGrabbable } from './index'

/**
 * `?xr` を付けて開くとWebXRエミュレータ(iwer)を注入する自動テストモード。
 * playwright等から `window.__xrdevice` で頭・コントローラの姿勢/ボタン操作を、
 * `window.__grab_<id>` で各テスト対象のGrabbableHandleを直接叩いて検証できる。
 */
const xrTest = import.meta.env.DEV && new URLSearchParams(window.location.search).has('xr')
if (xrTest) {
  const { XRDevice, metaQuest3 } = await import('iwer')
  const xrdevice = new XRDevice(metaQuest3)
  xrdevice.installRuntime({ forceInstall: true })
  ;(window as unknown as Record<string, unknown>).__xrdevice = xrdevice
}

const EnableXR = () => {
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    gl.xr.enabled = true
    const btn = VRButton.createButton(gl)
    document.body.appendChild(btn)
    return () => {
      btn.remove()
    }
  }, [gl])
  return null
}

const _p = new Vector3()
const _q = new Quaternion()

const TestGrabbable = ({
  id,
  home,
  color,
  shape,
}: {
  id: string
  home: [number, number, number]
  color: string
  shape: 'box' | 'sphere'
}) => {
  const groupRef = useRef<Group>(null)
  const homePos = useRef(new Vector3(...home))
  const homeQuat = useRef(new Quaternion())

  const grab = useGrabbable({
    id,
    worldPose: (outPos, outQuat) => {
      outPos.copy(homePos.current)
      outQuat.copy(homeQuat.current)
    },
    defaultOffset: { position: new Vector3(0, 0, -0.3), quaternion: new Quaternion() },
    onGrabStart: (hand, viaGrip) => console.log(`[${id}] grabbed by ${hand} (viaGrip=${viaGrip})`),
    onDrop: (pose) => {
      console.log(`[${id}] dropped`, pose)
      if (pose) {
        homePos.current.copy(pose.position)
        homeQuat.current.copy(pose.quaternion)
      }
    },
  })

  useEffect(() => {
    ;(window as unknown as Record<string, unknown>)[`__grab_${id}`] = grab
  }, [grab, id])

  useFrame(() => {
    const g = groupRef.current
    if (!g) return
    if (grab.getAttachedPose(_p, _q)) {
      g.position.copy(_p)
      g.quaternion.copy(_q)
    } else if (!grab.isHeld) {
      g.position.copy(homePos.current)
      g.quaternion.copy(homeQuat.current)
    }
  })

  return (
    <group ref={groupRef} position={home} onClick={() => grab.grabViaClick()}>
      {shape === 'box' ? (
        <mesh castShadow>
          <boxGeometry args={[0.15, 0.15, 0.15]} />
          <meshStandardMaterial color={color} />
        </mesh>
      ) : (
        <mesh castShadow>
          <sphereGeometry args={[0.1, 16, 16]} />
          <meshStandardMaterial color={color} />
        </mesh>
      )}
    </group>
  )
}

const App = () => (
  <Canvas camera={{ position: [0, 1.4, 1.5] }} shadows>
    <EnableXR />
    <XRGrabProvider grabRadius={0.45}>
      <TestGrabbable id="box" home={[-0.2, 1.2, -0.5]} color="#e05d5d" shape="box" />
      <TestGrabbable id="ball" home={[0.2, 1.2, -0.5]} color="#5d8fe0" shape="sphere" />
    </XRGrabProvider>
    <ambientLight intensity={0.6} />
    <directionalLight position={[3, 5, 2]} intensity={1} castShadow />
    <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
      <planeGeometry args={[10, 10]} />
      <meshStandardMaterial color="#2a2f3a" />
    </mesh>
    <gridHelper args={[10, 10, '#777777', '#444444']} position={[0, 0.001, 0]} />
  </Canvas>
)

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Root element not found')

createRoot(rootElement).render(<App />)
