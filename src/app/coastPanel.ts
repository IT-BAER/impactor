import { h } from '../ui/dom'
import { formatLength, formatSimTime, type UnitSystem } from '../ui/format'
import type { CoastRow } from './coasts'

export interface CoastPanelApi {
  /** null hides the panel. */
  setRows(rows: CoastRow[] | null, cellKm?: number): void
  setUnits(units: UnitSystem): void
}

export function createCoastPanel(container: HTMLElement, units: UnitSystem): CoastPanelApi {
  const root = h('section', { class: 'ui-panel ui-fade app-coasts', 'aria-label': 'Tsunami at the coasts', hidden: true })
  const list = h('table', { class: 'app-coast-table' })
  const note = h('p', { class: 'ui-muted app-coast-note' })
  root.append(h('h2', {}, 'Tsunami at the coasts ', h('span', { class: 'ui-badge', text: 'low confidence' })), list, note)
  container.append(root)
  let last: CoastRow[] | null = null
  let lastCell = 0

  const render = () => {
    root.hidden = !last
    if (!last) return
    list.replaceChildren(
      h('thead', {}, h('tr', {}, h('th', { text: 'Coast' }), h('th', { text: 'Arrival' }), h('th', { text: 'Max wave' }))),
      h('tbody', {}, ...last.map((r) => h('tr', {},
        h('td', { text: `${r.name} (${r.countryCode})` }),
        h('td', { text: r.arrivalS === null ? 'not yet' : formatSimTime(r.arrivalS) }),
        h('td', { text: r.arrivalS === null ? '' : formatLength(r.maxAmplitudeM, units) }),
      ))),
    )
    note.textContent = `Wave height at the nearest sea cell of a ${Math.round(lastCell)} km grid, offshore. Run-up on the shore is often several times higher.`
  }

  return {
    setRows(rows, cellKm = lastCell) {
      last = rows
      lastCell = cellKm
      render()
    },
    setUnits(u) {
      units = u
      render()
    },
  }
}
