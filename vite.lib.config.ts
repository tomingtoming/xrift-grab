import react from '@vitejs/plugin-react'
import path from 'path'
import { defineConfig } from 'vite'
import dts from 'vite-plugin-dts'

/**
 * ライブラリビルド（npmパッケージ `xrift-grab` 本体）。
 * dev.tsx（動作確認ハーネス）は含まない。依存は全てexternal＝実行時は
 * 消費側アプリのreact/three/@react-three/fiberに乗る。
 */
export default defineConfig({
  publicDir: false,
  plugins: [
    react(),
    dts({
      insertTypesEntry: true,
      include: ['src/index.ts', 'src/readLocalGripWorldPose.ts', 'src/GrabContext.tsx', 'src/XRGrabProvider.tsx', 'src/useGrabbable.ts'],
      outDir: 'lib',
    }),
  ],
  build: {
    outDir: 'lib',
    lib: {
      entry: path.resolve(__dirname, 'src/index.ts'),
      formats: ['es'],
      fileName: 'index',
    },
    rollupOptions: {
      external: [/^react($|\/)/, /^react-dom($|\/)/, /^three($|\/)/, /^@react-three\//],
    },
  },
})
