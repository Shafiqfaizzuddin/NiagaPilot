import process from 'node:process'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ command, mode }) => {
  const localDebugToken = command === 'serve'
    ? loadEnv(mode, process.cwd(), '').APPCHECK_DEBUG_TOKEN?.trim()
    : ''

  return {
    plugins: [
      {
        name: 'local-app-check-debug-token',
        transformIndexHtml: localDebugToken
          ? {
            order: 'pre',
            handler: () => [{
              tag: 'script',
              children: `self.FIREBASE_APPCHECK_DEBUG_TOKEN = ${JSON.stringify(localDebugToken).replace(/</g, '\\u003c')}`,
              injectTo: 'head-prepend',
            }],
          }
          : undefined,
      },
      react(),
      tailwindcss(),
    ],
    test: {
      include: ['src/**/*.test.{js,jsx}', 'tests/server/**/*.test.js'],
    },
  }
})
