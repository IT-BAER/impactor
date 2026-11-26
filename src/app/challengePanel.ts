import { h } from '../ui/dom'
import type { Challenge, ChallengeOutcome, ChallengeProgress, GoalQuantity } from './challenges'

const QUANTITY_TEXT: Record<GoalQuantity, string> = {
  airburstAltitudeM: 'Airburst altitude',
  breakupAltitudeM: 'Breakup altitude',
  energyMt: 'Energy',
  finalCraterDiameterM: 'Final crater diameter',
  transientCraterDiameterM: 'Transient crater diameter',
  regime: 'Outcome',
}

function formatGoalValue(q: GoalQuantity, v: number | string): string {
  if (typeof v === 'string') return v
  if (q === 'energyMt') return `${Number(v.toPrecision(3)).toLocaleString('en')} Mt TNT`
  return v >= 1000 ? `${Number((v / 1000).toPrecision(3)).toLocaleString('en')} km` : `${Math.round(v)} m`
}

function toleranceText(c: Challenge['goals'][number]): string {
  if (!c.tolerance) return ''
  return 'relative' in c.tolerance ? ` ± ${Math.round(c.tolerance.relative * 100)} %` : ` ± ${formatGoalValue(c.quantity, c.tolerance.absolute)}`
}

export interface ChallengePanelOptions {
  challenges: Challenge[]
  progress: ChallengeProgress
  onSelect(challenge: Challenge | null): void
  /** True when the published estimate does not meet the goals in this model. */
  estimateMisses?(challenge: Challenge): boolean
}

export interface ChallengePanelApi {
  setVisible(on: boolean): void
  setProgress(progress: ChallengeProgress): void
  showOutcome(outcome: ChallengeOutcome | null): void
  dispose(): void
}

export function createChallengePanel(container: HTMLElement, opts: ChallengePanelOptions): ChallengePanelApi {
  let progress = opts.progress
  let selected: Challenge | null = null
  const root = h('section', { class: 'ui-panel ui-fade app-challenges', 'aria-label': 'Challenges', hidden: true })
  root.append(h('h2', { text: 'Challenges' }))
  const list = h('ol', { class: 'app-challenge-list' })
  const detail = h('div', { class: 'app-challenge-detail' })
  root.append(list, detail)

  const renderList = () => {
    list.replaceChildren(
      ...opts.challenges.map((c) => {
        const done = Boolean(progress.completed[c.id])
        const btn = h('button', { type: 'button', class: 'app-challenge-item', 'aria-pressed': String(selected?.id === c.id) },
          h('span', { class: 'app-challenge-name', text: c.name }),
          h('span', { class: done ? 'app-challenge-done' : 'ui-muted', text: done ? 'Done' : c.date?.slice(0, 4) ?? c.age?.replace('+-', '±') ?? '' }),
        )
        btn.addEventListener('click', () => {
          selected = selected?.id === c.id ? null : c
          renderList()
          renderDetail(null)
          opts.onSelect(selected)
        })
        return h('li', {}, btn)
      }),
    )
  }

  const renderDetail = (outcome: ChallengeOutcome | null) => {
    if (!selected) {
      detail.replaceChildren(h('p', { class: 'ui-muted', text: 'Pick an event. The target is set for you; find the object and entry that reproduce what was observed.' }))
      return
    }
    const c = selected
    const goals = h('ul', { class: 'app-challenge-goals' },
      ...c.goals.map((g, i) => {
        const res = outcome?.goals[i]
        const actual = res ? (res.actual === null ? 'none' : formatGoalValue(g.quantity, res.actual)) : null
        return h('li', { class: res ? (res.passed ? 'app-goal-pass' : 'app-goal-fail') : '' },
          h('span', { text: `${QUANTITY_TEXT[g.quantity]}: ${formatGoalValue(g.quantity, g.value)}${toleranceText(g)}` }),
          actual !== null ? h('span', { class: 'app-goal-actual', text: ` (yours: ${actual})` }) : null,
        )
      }),
    )
    const hint = h('details', { class: 'app-challenge-hint' },
      h('summary', { text: 'Show the published estimate' }),
      h('p', { text: `${c.scenario.impactor.diameterM} m, ${c.scenario.impactor.densityKgM3} kg/m³, ${(c.scenario.entry.velocityMS / 1000).toFixed(1)} km/s, ${c.scenario.entry.angleDeg}° above the horizon, heading ${c.scenario.entry.azimuthDeg}°.` }),
      opts.estimateMisses?.(c) ? h('p', { class: 'ui-muted', text: 'In this model these published values miss the goal: the scaling laws are approximate. A nearby combination passes.' }) : '',
      h('ul', { class: 'app-challenge-sources' }, ...c.sources.map((s) => {
        const href = s.doi ? `https://doi.org/${s.doi}` : s.url
        return h('li', {}, href ? h('a', { href, target: '_blank', rel: 'noopener', text: s.citation }) : s.citation)
      })),
    )
    const verdict = outcome ? h('p', { class: outcome.passed ? 'app-goal-pass' : 'app-goal-fail', text: outcome.passed ? 'Reproduced within the tolerance.' : 'Not yet within the tolerance.' }) : null
    detail.replaceChildren(h('h3', { text: c.name }), h('p', { text: c.description }), goals, verdict ?? '', hint)
  }

  renderList()
  renderDetail(null)
  container.append(root)

  return {
    setVisible(on) {
      root.hidden = !on
    },
    setProgress(p) {
      progress = p
      renderList()
    },
    showOutcome(outcome) {
      renderDetail(outcome)
    },
    dispose() {
      root.remove()
    },
  }
}
