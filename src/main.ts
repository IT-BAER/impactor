import { bootFail } from './app/boot'

const app = document.getElementById('app')
if (!app) throw new Error('#app element missing')

const gl = document.createElement('canvas').getContext('webgl2')
if (!gl) {
  app.textContent = 'Impactor needs WebGL 2. Your browser or graphics driver does not provide it.'
  bootFail(app.textContent)
} else {
  import('./app/game')
    .then(({ startGame }) => startGame(app))
    .catch((e: unknown) => {
      console.error(e)
      app.textContent = `Impactor could not start: ${(e as Error).message ?? String(e)}`
      bootFail(app.textContent)
    })
}
