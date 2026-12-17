import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  DEFAULT_MEDIA_GAP_MM,
  PRINT_TARGET_3NSTAR,
  PRINT_TARGET_STANDARD,
  formatPrintSizeCm,
  normalizePrintTarget,
  resolveThermalPrintLayout,
  suggestThreeNStarMedia,
} from '../src/lib/printLayout'
import { packTsplBitmap } from '../src/lib/print/tspl'
import { buildPrintPageCss } from '../src/lib/print/browserPrint'

function findByteSequence(haystack: Uint8Array, needle: Uint8Array) {
  for (let index = 0; index <= haystack.length - needle.length; index += 1) {
    let matched = true
    for (let needleIndex = 0; needleIndex < needle.length; needleIndex += 1) {
      if (haystack[index + needleIndex] !== needle[needleIndex]) {
        matched = false
        break
      }
    }
    if (matched) return index
  }
  return -1
}

const direct = resolveThermalPrintLayout({
  designWidthMm: 100,
  designHeightMm: 80,
  mediaWidthMm: 100,
  mediaLengthMm: 80,
})

assert.equal(direct.ok, true)
if (direct.ok) {
  assert.equal(direct.rotation, 'none')
  assert.equal(direct.mediaGapMm, DEFAULT_MEDIA_GAP_MM)
}

const rotated = resolveThermalPrintLayout({
  designWidthMm: 200,
  designHeightMm: 100,
  mediaWidthMm: 100,
  mediaLengthMm: 200,
  mediaGapMm: 2.5,
})

assert.equal(rotated.ok, true)
if (rotated.ok) {
  assert.equal(rotated.rotation, 'rotate_90')
  assert.equal(rotated.mediaWidthMm, 100)
  assert.equal(rotated.mediaLengthMm, 200)
  assert.equal(rotated.mediaGapMm, 2.5)
}

const incompatible = resolveThermalPrintLayout({
  designWidthMm: 120,
  designHeightMm: 70,
  mediaWidthMm: 100,
  mediaLengthMm: 80,
})

assert.equal(incompatible.ok, false)

const tooWide = resolveThermalPrintLayout({
  designWidthMm: 110,
  designHeightMm: 80,
  mediaWidthMm: 110,
  mediaLengthMm: 80,
})

assert.equal(tooWide.ok, false)
assert.deepEqual(suggestThreeNStarMedia(200, 100), { widthMm: 100, lengthMm: 200 })
assert.equal(normalizePrintTarget(PRINT_TARGET_3NSTAR), PRINT_TARGET_3NSTAR)
assert.equal(normalizePrintTarget('legacy'), PRINT_TARGET_STANDARD)

const grayscale = new Uint8Array([
  0, 255, 0, 255, 0, 255, 0, 255,
  0, 0, 0, 0, 0, 0, 0, 0,
])
const packed = packTsplBitmap({
  grayscale,
  widthPx: 8,
  heightPx: 2,
  widthMm: 1,
  heightMm: 2,
  gapMm: 3,
  copies: 2,
  colorMode: 'normal',
  rotationApplied: 'none',
})
const text = new TextDecoder().decode(packed.bytes)
assert.match(text, /SIZE 1\.0 mm, 2\.0 mm/)
assert.match(text, /GAP 3\.0 mm, 0 mm/)
assert.match(text, /PRINT 1,2/)
assert.equal(packed.bytesPerRow, 1)
assert.equal(packed.metadata.dotsWidth, 8)

const marker = new TextEncoder().encode('BITMAP 0,0,1,2,1,')
const bitmapStart = findByteSequence(packed.bytes, marker) + marker.length
assert.equal(bitmapStart >= marker.length, true)
assert.equal(packed.bytes[bitmapStart], 0b01010101)
assert.equal(packed.bytes[bitmapStart + 1], 0)

const inverted = packTsplBitmap({
  grayscale,
  widthPx: 8,
  heightPx: 2,
  widthMm: 1,
  heightMm: 2,
  gapMm: 3,
  copies: 1,
  colorMode: 'inverted',
  rotationApplied: 'none',
})
const invertedStart = findByteSequence(inverted.bytes, marker) + marker.length
assert.equal(inverted.bytes[invertedStart], 0b10101010)
assert.equal(inverted.bytes[invertedStart + 1], 0b11111111)

const pageCss = buildPrintPageCss({ widthMm: 100, heightMm: 50 })
assert.match(pageCss, /@page \{ size: 100mm 50mm; margin: 0; \}/)
assert.throws(() => buildPrintPageCss({ widthMm: 0, heightMm: 50 }))

assert.equal(
  formatPrintSizeCm({ print_target: PRINT_TARGET_3NSTAR, width_mm: 203, height_mm: 100, media_width_mm: 100, media_length_mm: 203 }),
  '10x20,3 cm',
)
assert.equal(
  formatPrintSizeCm({ print_target: PRINT_TARGET_3NSTAR, width_mm: 100, height_mm: 50, media_width_mm: 100, media_length_mm: 50 }),
  '10x5 cm',
)
assert.equal(formatPrintSizeCm({ print_target: PRINT_TARGET_STANDARD, width_mm: 216, height_mm: 279 }), '21,6x27,9 cm')

// Regla de negocio: el modulo de impresion nunca descarga el documento.
const printClientSource = readFileSync('src/components/print/PrintClient.tsx', 'utf8')
const browserPrintSource = readFileSync('src/lib/print/browserPrint.ts', 'utf8')
assert.doesNotMatch(printClientSource + browserPrintSource, /\.download\s*=|window\.open\(/)

console.log('print layout checks passed')
