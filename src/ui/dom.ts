type Attrs = Record<string, string | number | boolean | undefined>

/** Minimal element builder; text always goes through textContent. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue
    if (k === 'class') node.className = String(v)
    else if (k === 'text') node.textContent = String(v)
    else node.setAttribute(k, v === true ? '' : String(v))
  }
  for (const c of children) if (c !== null && c !== undefined) node.append(c)
  return node
}

export function clear(node: Element): void {
  node.replaceChildren()
}

let uid = 0
export function nextId(prefix: string): string {
  return `${prefix}-${++uid}`
}

/** Labelled control row: returns the row and the id to put on the control. */
export function labelled(label: string, control: HTMLElement, id: string): HTMLElement {
  return h('div', { class: 'ui-row' }, h('label', { for: id, text: label }), control)
}

/** Map a 0..1 slider position to a value on a log scale and back. */
export const logScale = {
  toValue: (p: number, min: number, max: number) => min * Math.pow(max / min, p),
  toPos: (v: number, min: number, max: number) => Math.log(v / min) / Math.log(max / min),
}
