import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

export const ROOT = resolve(import.meta.dirname, '..', '..')
export const OUT_DIR = join(ROOT, 'public', 'data')
/** Shared, git-ignored download cache next to the worktrees; override with IMPACTOR_DATA_CACHE. */
export const CACHE_DIR = process.env.IMPACTOR_DATA_CACHE ?? resolve(ROOT, '..', '..', '.data-cache')

export const SOURCES = {
  ghsPopTif: join(CACHE_DIR, 'ghs-pop', 'GHS_POP_E2025_GLOBE_R2023A_4326_30ss_V1_0.tif'),
  citiesTxt: join(CACHE_DIR, 'geonames', 'cities15000.txt'),
  etopoTif: join(CACHE_DIR, 'ETOPO_2022_v1_30s_N90W180_surface.tif'),
}

export function writeOut(path: string, data: Uint8Array | string): void {
  const full = join(OUT_DIR, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, data)
}

/** Each step writes `<step>.done.json` (its manifest part) last, so a finished step is skipped on rerun. */
export function stepDone<T>(step: string): T | null {
  const p = join(OUT_DIR, `${step}.done.json`)
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as T) : null
}

export function markDone(step: string, info: unknown): void {
  writeOut(`${step}.done.json`, JSON.stringify(info))
}

export function requireSource(path: string): void {
  if (!existsSync(path)) throw new Error(`missing source file ${path}; download and extract it into ${CACHE_DIR}`)
}

export function listFiles(dir = OUT_DIR): [string, number][] {
  const out: [string, number][] = []
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name)
      const s = statSync(p)
      if (s.isDirectory()) walk(p)
      else out.push([relative(OUT_DIR, p).replaceAll('\\', '/'), s.size])
    }
  }
  if (existsSync(dir)) walk(dir)
  return out.sort((a, b) => (a[0] < b[0] ? -1 : 1))
}
