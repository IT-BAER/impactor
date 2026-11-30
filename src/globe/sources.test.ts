import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchEoxBitmap } from './sources'

function respond(type: string) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob([new Uint8Array(4)], { type }), { headers: { 'content-type': type } })))
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ close() {} })))
}

describe('fetchEoxBitmap', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('returns the decoded image for a real JPEG tile', async () => {
    respond('image/jpeg')
    expect(await fetchEoxBitmap('https://x/9/1/1.jpg')).not.toBeNull()
  })

  it('treats the flat PNG that EOX serves for open ocean past level 8 as no data', async () => {
    respond('image/png')
    expect(await fetchEoxBitmap('https://x/9/169/397.jpg')).toBeNull()
    expect(createImageBitmap).not.toHaveBeenCalled()
  })
})
