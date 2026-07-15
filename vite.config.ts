import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'

/**
 * dev.tsx（掴み機構の単体動作確認ハーネス）用の設定。
 * xrift-grabはXRiftアイテムではないのでModule Federationは使わない。
 */
export default defineConfig({
  // LAN内の別デバイス（実機ヘッドセット）からhttpsでdevプレビューするための設定
  server: {
    host: true,
    allowedHosts: true,
  },
  plugins: [
    // XRIFT_GRAB_HTTP=1 でhttpsを外す（ヘッドレス自動テスト用。localhostのhttpはsecure contextなのでWebXR可）
    ...(process.env.XRIFT_GRAB_HTTP ? [] : [basicSsl()]),
    react(),
  ],
  build: {
    target: 'esnext',
  },
  define: {
    global: 'globalThis',
  },
})
