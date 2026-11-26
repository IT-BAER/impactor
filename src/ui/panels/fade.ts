export interface FadeController {
  setCinematic(on: boolean): void
  readonly cinematic: boolean
}

/**
 * Toggles data-cinematic on the UI root. styles.css fades every .ui-fade element out
 * (and drops it from the tab order) and keeps .ui-time-label; reduced motion removes the transition.
 */
export function createFadeController(root: HTMLElement): FadeController {
  let cinematic = false
  root.dataset.cinematic = 'false'
  return {
    get cinematic() {
      return cinematic
    },
    setCinematic(on) {
      cinematic = on
      root.dataset.cinematic = String(on)
    },
  }
}
