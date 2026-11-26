import { dataAttributions } from '../data/attributions'
import { globeAttributions } from '../globe/sources'
import { sources } from '../physics'
import { globalBands, globalNotes, intro, licences, limits, paperVsLive, privacy, src, stages, validation } from './content'
import type { Stage } from './content'
import { modelEntries } from '../app/objectModel'
import { runExamples } from './examples'
import type { ComparedExample } from './examples'
import { groupSources } from './sourcesView'

export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function fmt(n: number): string {
  if (n === 0) return '0'
  const a = Math.abs(n)
  if (a >= 1e5 || a < 1e-2) return n.toExponential(3).replace('e+', 'e')
  return String(Number(n.toPrecision(5)))
}

const pct = (x: number): string => {
  const t = (Math.abs(x) * 100).toFixed(2)
  return `${Number(t) === 0 ? '' : x >= 0 ? '+' : '−'}${t} %`
}

/** Scrollable region so wide tables stay reachable by keyboard. */
function table(caption: string, head: readonly string[], rows: readonly (readonly string[])[], cls = ''): string {
  const th = head.map((h) => `<th scope="col">${h}</th>`).join('')
  const tr = rows.map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`).join('')
  return `<div class="table-wrap" role="region" aria-label="${esc(caption)}" tabindex="0"><table class="${cls}"><caption>${esc(caption)}</caption><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`
}

function stageHtml(s: Stage): string {
  const body =
    s.rows.length === 0
      ? ''
      : table(
          `Equations: ${s.title}`,
          ['Eq.', 'Relation', 'Source'],
          s.rows.map(([eq, rel, ids, note]) => [
            eq || '&ndash;',
            `<span class="eq">${rel}</span>${note ? `<span class="note">${note}</span>` : ''}`,
            ids.map(src).join(' '),
          ]),
          'eq-table',
        )
  const extra = s.id === 'global' ? globalBandsHtml() + globalNotes : ''
  return `<article class="stage" id="stage-${s.id}"><h3>${s.title}</h3>${s.intro}${body}${extra}</article>`
}

function globalBandsHtml(): string {
  return table(
    'Global effect classes by energy',
    ['Class', 'From', 'Description', 'Source'],
    globalBands.map((b) => [b.cls, b.from, b.text, src(b.source)]),
  )
}

export function examplesHtml(list: readonly ComparedExample[]): string {
  return list
    .map((ex) => {
      const tested = ex.compared.filter((r) => !r.differs)
      const ok = tested.filter((r) => r.ok).length
      const rows = ex.compared.map((r) => [
        esc(r.label),
        esc(r.printed),
        r.ours === null ? 'not computed' : esc(fmt(r.ours)),
        r.deviation === null ? '&ndash;' : pct(r.deviation),
        r.differs ? esc(r.differs) : r.ok ? 'within tolerance' : '<strong class="bad">outside tolerance</strong>',
      ])
      const differing = ex.compared.length - tested.length
      return `<article class="example"><h4>${esc(ex.title)}</h4><p>${esc(ex.summary)} Regime computed here: <strong>${esc(ex.regime)}</strong>.
        ${ok} of ${tested.length} compared rows within tolerance${differing ? `; ${differing} rows differ by design` : ''}.</p>${table(ex.title, ['Quantity', 'Live EIEP printed', 'This code now', 'Deviation', 'Tolerance rule'], rows, 'live-table')}</article>`
    })
    .join('')
}

function validationHtml(): string {
  const v = validation
  return `${v.intro}${table('Reference-case match against the live calculator', ['Field', 'Matched / compared', 'Worst relative error'], v.table)}${v.notCompared}${v.gaps}
  <h3>Live comparison</h3>
  <p>The three tables below are computed in your browser from the same physics module the simulator uses, so they always reflect the current code. The &ldquo;printed&rdquo; column is copied from the live calculator output.</p>
  ${examplesHtml(runExamples())}`
}

function limitsHtml(): string {
  const l = limits
  return `<h3>Limits stated by the paper</h3>
  ${table('Limits of the Collins, Melosh and Marcus (2005) scaling laws', ['#', 'Stated limit'], l.paper.map(([id, t]) => [id, t]))}
  <p>Planet-scale tests of the paper (Table 5, volume ratio):</p>
  ${table('Table 5, transient crater volume against Earth volume', ['Ratio', 'Program output'], l.table5.map(([a, b]) => [a, b]))}
  ${l.more}`
}

function sourcesHtml(): string {
  return groupSources(sources)
    .map((g) => {
      const items = g.entries
        .map(([id, e]) => {
          const links = [
            e.doi ? `<a href="https://doi.org/${esc(e.doi)}" rel="noopener noreferrer">doi:${esc(e.doi)}</a>` : '',
            e.url ? `<a href="${esc(e.url)}" rel="noopener noreferrer">${esc(e.url)}</a>` : '',
          ].filter(Boolean)
          return `<li id="src-${esc(id)}"><span class="cite">${esc(e.citation)}</span>${links.length ? `<span class="links">${links.join(' ')}</span>` : ''}<span class="id">id: <code>${esc(id)}</code></span></li>`
        })
        .join('')
      return `<h3>${esc(g.title)}</h3><ul class="sources">${items}</ul>`
    })
    .join('')
}

export function modelCreditsHtml(): string {
  const items = modelEntries.map((m) => {
    const note = m.modified ? `; modified: ${esc(m.modified)}` : ''
    return `<li id="model-${esc(m.objectId)}"><a href="${esc(m.sourceUrl)}" rel="noopener noreferrer">${esc(m.credit)}</a> (${esc(m.licence)}${note})</li>`
  })
  return `<p>All models are also optimised for the web (welded, textures resized, compressed). Models from CC BY-SA sources are shared under the same licence.</p><ul class="credits">${items.join('')}</ul>`
}

function creditsHtml(): string {
  const list = (items: readonly string[]) => `<ul class="credits">${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`
  return `<h3>Imagery and terrain</h3>${list(globeAttributions)}
  <h3>Data</h3>${list(dataAttributions)}
  <h3>3D models</h3>${modelCreditsHtml()}
  <h3>Software</h3>
  <ul class="credits">${licences.map((l) => `<li>${esc(l.name)} (${esc(l.licence)})</li>`).join('')}</ul>`
}

export interface Section {
  id: string
  title: string
  html: string
  children?: { id: string; title: string }[]
}

export function buildSections(): Section[] {
  return [
    { id: 'what', title: 'What it computes', html: intro },
    {
      id: 'chain',
      title: 'Model chain and equations',
      html: `<p>Each stage lists the equations used, with the number in the cited source and its id from the source list. Rows marked <strong>live</strong> follow the code of the live
      calculator instead of the printed paper, because the reference cases are reproduced by that code (see the table after the stages).</p>
      ${stages.map(stageHtml).join('')}
      <h3 id="paper-vs-live">Paper versus live code</h3>
      <p>Where the 2005 paper and the live calculator differ, the simulator follows the live code. Each choice was decided by the reference case named in the last column.</p>
      ${table('Paper versus live code', ['Item', 'Paper', 'Implemented (live)', 'Deciding reference case'], paperVsLive)}`,
      children: stages.map((s) => ({ id: `stage-${s.id}`, title: s.title })),
    },
    { id: 'validation', title: 'Validation', html: validationHtml() },
    { id: 'limits', title: 'Validity limits and warnings', html: limitsHtml() },
    { id: 'sources', title: 'Sources', html: `<p>Every source id used by the physics module appears here.</p>${sourcesHtml()}` },
    { id: 'credits', title: 'Data and imagery credits', html: creditsHtml() },
    { id: 'privacy', title: 'Privacy', html: privacy },
  ]
}

export function tocHtml(sections: readonly Section[]): string {
  return sections
    .map((s) => {
      const kids = s.children ? `<ol>${s.children.map((c) => `<li><a href="#${c.id}">${c.title}</a></li>`).join('')}</ol>` : ''
      return `<li><a href="#${s.id}">${s.title}</a>${kids}</li>`
    })
    .join('')
}

export function sectionsHtml(sections: readonly Section[]): string {
  return sections.map((s) => `<section id="${s.id}" aria-labelledby="h-${s.id}"><h2 id="h-${s.id}">${s.title}</h2>${s.html}</section>`).join('')
}
