import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [solid()],
  // 拡張機能内では相対パスで読み込ませる
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'esnext',
    // MV3 の CSP ではインラインスクリプト不可なので modulepreload ポリフィルを入れない
    modulePreload: false,
    rollupOptions: {
      input: {
        newtab: fileURLToPath(new URL('./newtab.html', import.meta.url)),
      },
    },
  },
  server: {
    open: '/newtab.html',
  },
});
