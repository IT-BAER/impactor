// Loading screen: the #boot overlay is plain markup in index.html, so it shows before any script runs.

export function bootStep(text: string): void {
  const step = document.getElementById('boot-step')
  if (step) step.textContent = text
}

/** Shows a start error in the overlay and stops the spinner. */
export function bootFail(text: string): void {
  bootStep(text)
  document.getElementById('boot')?.classList.add('boot-failed')
}

/** Fades the overlay out and removes it. */
export function bootDone(): void {
  const boot = document.getElementById('boot')
  if (!boot) return
  boot.classList.add('boot-done')
  window.setTimeout(() => boot.remove(), 600)
}

/** Lets the browser paint the current step before the next long stretch of main-thread work. */
export function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => window.setTimeout(resolve, 0)))
}

/** True once the globe drew a frame and no tile is loading or waiting; gives up after timeoutMs. */
export async function waitForGlobe(stats: () => { loading: number; pending: number; drawCalls: number }, timeoutMs = 20_000): Promise<void> {
  const t0 = performance.now()
  for (;;) {
    await nextPaint()
    const s = stats()
    if ((s.drawCalls > 0 && s.loading + s.pending === 0) || performance.now() - t0 > timeoutMs) return
  }
}
