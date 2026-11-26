import './methods.css'
import { buildSections, sectionsHtml, tocHtml } from './render'

const main = document.getElementById('main')
const toc = document.getElementById('toc-list')
if (!main || !toc) throw new Error('methods.html is missing #main or #toc-list')

const sections = buildSections()
toc.innerHTML = tocHtml(sections)
main.innerHTML = sectionsHtml(sections)

// Content is injected after load, so the browser could not honour a hash in the address.
if (location.hash.length > 1) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView()

// Mark the section being read in the table of contents.
const links = new Map<string, HTMLAnchorElement>()
toc.querySelectorAll<HTMLAnchorElement>(':scope > li > a').forEach((a) => links.set(a.hash.slice(1), a))
const observer = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue
      links.forEach((a) => a.removeAttribute('aria-current'))
      links.get(e.target.id)?.setAttribute('aria-current', 'true')
    }
  },
  { rootMargin: '0px 0px -70% 0px' },
)
links.forEach((_a, id) => {
  const el = document.getElementById(id)
  if (el) observer.observe(el)
})
