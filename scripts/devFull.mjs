import { spawn, spawnSync } from 'node:child_process'

const windows = process.platform === 'win32'
const children = []
let stopping = false

function stop(signal = 'SIGTERM') {
  if (stopping) return
  stopping = true
  for (const child of children) {
    if (windows && child.pid) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    else child.kill(signal)
  }
}

for (const script of ['ai:local:watch', 'dev']) {
  const child = spawn(windows ? 'cmd.exe' : 'npm', windows
    ? ['/d', '/s', '/c', `npm run ${script}`]
    : ['run', script], { stdio: 'inherit' })
  children.push(child)
  child.on('error', (error) => { console.error(`Could not start ${script}: ${error.message}`); process.exitCode = 1; stop() })
  child.on('exit', (code) => { if (!stopping) { process.exitCode = code || 1; stop() } })
}

process.on('SIGINT', () => { stop('SIGINT'); process.exitCode = 130 })
process.on('SIGTERM', () => { stop('SIGTERM'); process.exitCode = 143 })
