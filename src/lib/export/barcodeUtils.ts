import JsBarcode from 'jsbarcode'
import { PIXELS_PER_MM } from '@/lib/constants'
import { resolveBarcodeFont } from './barcodeTypography'

export type BarcodeFormat = 'ean13' | 'code128'

export type BarcodeErrorCode = 'missing' | 'invalid' | 'render_error' | 'dom_unavailable'

export const EAN13_DIGIT_GAP_OPTIONS_MM = [0.5, 0.75, 1, 1.25, 1.5, 2] as const
export const EAN13_DIGIT_SIZE_OPTIONS_PERCENT = [70, 75, 80, 85, 90, 95, 100, 105, 110] as const
const DEFAULT_EAN13_DIGIT_GAP_MM = 1
const BASE_DIGIT_GAP_MM = 0.5
const DEFAULT_EAN13_DIGIT_SIZE_PERCENT = 100

export interface BarcodeResult {
    ok: boolean
    normalizedValue: string
    svgMarkup: string | null
    errorCode: BarcodeErrorCode | null
    errorMessage: string | null
}

export interface BarcodeRenderOptions {
    width?: number
    height?: number
    xDimensionMm?: number
    barHeightMm?: number
    quietZoneX?: number
    displayValue?: boolean
    fontFamily?: unknown
    digitGapMm?: number | string | null
    digitSizePercent?: number | string | null
}

const EAN13_SAMPLE = '7701234567897'
const CODE128_SAMPLE = 'VCOC01-0199-KND-0321'

export function resolveEan13DigitGapMm(value: unknown) {
    const gapMm = typeof value === 'string' ? Number(value) : value
    return EAN13_DIGIT_GAP_OPTIONS_MM.find(option => option === gapMm) ?? DEFAULT_EAN13_DIGIT_GAP_MM
}

export function resolveEan13DigitSizePercent(value: unknown) {
    const size = typeof value === 'string' ? Number(value) : value
    return EAN13_DIGIT_SIZE_OPTIONS_PERCENT.find(option => option === size) ?? DEFAULT_EAN13_DIGIT_SIZE_PERCENT
}

export function resolveBarcodeFormat(input?: { barcodeFormat?: string | null; dataField?: string | null } | null): BarcodeFormat {
    const rawFormat = String(input?.barcodeFormat || '').trim().toLowerCase()
    if (rawFormat === 'ean13' || rawFormat === 'code128') return rawFormat
    if (String(input?.dataField || '').trim() === 'code') return 'code128'
    return 'ean13'
}

export function getBarcodeSampleValue(format: BarcodeFormat): string {
    return format === 'code128' ? CODE128_SAMPLE : EAN13_SAMPLE
}

function computeEan13Checksum(digits12: string): string {
    const sum = digits12
        .split('')
        .reduce((acc, digit, index) => acc + (Number(digit) * (index % 2 === 0 ? 1 : 3)), 0)
    return String((10 - (sum % 10)) % 10)
}

function normalizeValue(rawValue: unknown): string {
    return String(rawValue ?? '').trim()
}

export function validateBarcodeValue(rawValue: unknown, format: BarcodeFormat): Omit<BarcodeResult, 'svgMarkup'> {
    const trimmed = normalizeValue(rawValue)
    if (!trimmed) {
        return {
            ok: false,
            normalizedValue: '',
            errorCode: 'missing',
            errorMessage: format === 'code128'
                ? 'El valor para Code128 esta vacio.'
                : 'El codigo EAN esta vacio.'
        }
    }

    if (format === 'code128') {
        return {
            ok: true,
            normalizedValue: trimmed,
            errorCode: null,
            errorMessage: null,
        }
    }

    const digits = trimmed.replace(/[\s-]+/g, '')
    if (!/^\d{12,13}$/.test(digits)) {
        return {
            ok: false,
            normalizedValue: digits,
            errorCode: 'invalid',
            errorMessage: 'El codigo EAN debe tener 12 o 13 digitos numericos.'
        }
    }

    if (digits.length === 12) {
        return {
            ok: true,
            normalizedValue: `${digits}${computeEan13Checksum(digits)}`,
            errorCode: null,
            errorMessage: null,
        }
    }

    const expectedChecksum = computeEan13Checksum(digits.slice(0, 12))
    if (digits[12] !== expectedChecksum) {
        return {
            ok: false,
            normalizedValue: digits,
            errorCode: 'invalid',
            errorMessage: 'El codigo EAN-13 tiene un digito verificador invalido.'
        }
    }

    return {
        ok: true,
        normalizedValue: digits,
        errorCode: null,
        errorMessage: null,
    }
}

export function buildBarcode(rawValue: unknown, formatInput?: BarcodeFormat | string | null, options: BarcodeRenderOptions = {}): BarcodeResult {
    const format = formatInput === 'code128' ? 'code128' : 'ean13'
    const validation = validateBarcodeValue(rawValue, format)

    if (!validation.ok) {
        return {
            ...validation,
            svgMarkup: null,
        }
    }

    if (typeof document === 'undefined') {
        return {
            ...validation,
            ok: false,
            svgMarkup: null,
            errorCode: 'dom_unavailable',
            errorMessage: 'No hay DOM disponible para generar el SVG del barcode.',
        }
    }

    try {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
        const xMmRaw = typeof options.xDimensionMm === 'number' ? options.xDimensionMm : 0.33
        const xMm = xMmRaw > 0 ? xMmRaw : 0.33
        const xPx = Math.max(1, xMm * PIXELS_PER_MM)

        const barHeightMmRaw = typeof options.barHeightMm === 'number' ? options.barHeightMm : 20
        const barHeightMm = barHeightMmRaw > 0 ? barHeightMmRaw : 20
        const barHeightPx = Math.max(10, barHeightMm * PIXELS_PER_MM)

        const quietZoneXRaw = typeof options.quietZoneX === 'number' ? options.quietZoneX : 10
        const quietZoneX = quietZoneXRaw >= 0 ? quietZoneXRaw : 10
        const quietZonePx = Math.max(0, quietZoneX * xPx)
        const displayValue = options.displayValue !== false
        // Offset the digits after rendering so JsBarcode keeps the same guard bar heights.
        const digitOffsetPx = format === 'ean13' && displayValue
            ? (resolveEan13DigitGapMm(options.digitGapMm) - BASE_DIGIT_GAP_MM) * PIXELS_PER_MM
            : 0
        const digitScale = format === 'ean13' ? resolveEan13DigitSizePercent(options.digitSizePercent) / 100 : 1

        JsBarcode(svg, validation.normalizedValue, {
            format: format === 'ean13' ? 'EAN13' : 'CODE128',
            displayValue,
            margin: quietZonePx,
            width: xPx,
            height: barHeightPx,
            fontSize: 12,
            textMargin: BASE_DIGIT_GAP_MM * PIXELS_PER_MM,
            background: 'transparent',
            lineColor: '#111827',
        })

        const font = resolveBarcodeFont(options.fontFamily)
        let maxTextOffsetPx = 0
        for (const label of svg.querySelectorAll('text')) {
            const digitCount = label.textContent?.length ?? 0
            if (format === 'ean13' && digitCount > 0) {
                // Keep one module of clearance in the spaces reserved for the EAN digits.
                label.setAttribute('data-ean-max-width', String((digitCount === 1 ? 11 : 40) * xPx))
            }
            let textOffsetPx = digitOffsetPx
            if (digitScale !== 1 && digitCount > 0) {
                const currentSize = Number(label.getAttribute('font-size'))
                const adjustedSize = currentSize * digitScale
                label.setAttribute('font-size', String(adjustedSize))
                textOffsetPx += Math.max(0, adjustedSize - currentSize)
            }
            if (textOffsetPx > 0) {
                label.setAttribute('y', String(Number(label.getAttribute('y')) + textOffsetPx))
                maxTextOffsetPx = Math.max(maxTextOffsetPx, textOffsetPx)
            }
            if (font.value !== 'monospace') {
                label.style.fontFamily = font.family
                label.style.fontWeight = String(font.weight)
                label.style.fontVariantNumeric = 'tabular-nums'
            }
        }

        // Ensure proportional scaling when the container box is resized.
        // JsBarcode writes explicit width/height but not viewBox; preserveAspectRatio only works with a viewBox.
        const w = parseFloat(svg.getAttribute('width') || '0') || (options.width || 0)
        const h = parseFloat(svg.getAttribute('height') || '0') || (options.height || 0)
        if (w > 0 && h > 0) {
            const extraHeight = maxTextOffsetPx > 0
                ? Math.max(0, maxTextOffsetPx + BASE_DIGIT_GAP_MM * PIXELS_PER_MM - quietZonePx)
                : 0
            const height = h + extraHeight
            svg.setAttribute('viewBox', `0 0 ${w} ${height}`)
        }
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
        svg.setAttribute('width', '100%')
        svg.setAttribute('height', '100%')

        return {
            ...validation,
            svgMarkup: svg.outerHTML,
        }
    } catch (error) {
        return {
            ok: false,
            normalizedValue: validation.normalizedValue,
            svgMarkup: null,
            errorCode: 'render_error',
            errorMessage: error instanceof Error ? error.message : 'No se pudo renderizar el barcode.',
        }
    }
}
