'use client'

import React from 'react'
import { buildBarcode, getBarcodeSampleValue, resolveBarcodeFormat, type BarcodeFormat } from '@/lib/export/barcodeUtils'

export type BarcodeLikeElement = {
    width?: number
    height?: number
    dataField?: string
    barcodeFormat?: BarcodeFormat | string | null
    barcodeXDimensionMm?: number
    barcodeBarHeightMm?: number
    barcodeQuietZoneX?: number
    barcodeFontFamily?: string | null
    barcodeDigitGapMm?: number | string | null
    barcodeDigitSizePercent?: number | string | null
    barcodeOrientation?: 'horizontal' | 'vertical'
    barcodeFormatResolved?: BarcodeFormat
    barcodeValue?: string | null
    barcodeSvg?: string | null
    barcodeError?: string | null
}

interface BarcodeElementProps {
    el: BarcodeLikeElement
    rawValue?: unknown
    sampleWhenEmpty?: boolean
    className?: string
}

function fitEanDigits(root: HTMLElement) {
    for (const digitGroup of root.querySelectorAll<SVGTextElement>('text[data-ean-max-width]')) {
        digitGroup.removeAttribute('textLength')
        const maxWidth = Number(digitGroup.getAttribute('data-ean-max-width'))
        if (digitGroup.getComputedTextLength() > maxWidth) {
            digitGroup.setAttribute('textLength', String(maxWidth))
            digitGroup.setAttribute('lengthAdjust', 'spacingAndGlyphs')
        }
    }
}

export default function BarcodeElement({
    el,
    rawValue,
    sampleWhenEmpty = false,
    className = '',
}: BarcodeElementProps) {
    const svgContainer = React.useRef<HTMLDivElement>(null)
    const format = el.barcodeFormatResolved || resolveBarcodeFormat(el)
    const computed = React.useMemo(() => {
        if (el.barcodeSvg || el.barcodeError) {
            return {
                svgMarkup: el.barcodeSvg || null,
                errorMessage: el.barcodeError || null,
                normalizedValue: el.barcodeValue || '',
            }
        }

        const value = rawValue ?? el.barcodeValue ?? (sampleWhenEmpty ? getBarcodeSampleValue(format) : '')
        const result = buildBarcode(value, format, {
            width: el.width,
            height: el.height,
            xDimensionMm: el.barcodeXDimensionMm,
            barHeightMm: el.barcodeBarHeightMm,
            quietZoneX: el.barcodeQuietZoneX,
            fontFamily: el.barcodeFontFamily,
            digitGapMm: el.barcodeDigitGapMm,
            digitSizePercent: el.barcodeDigitSizePercent,
        })
        return {
            svgMarkup: result.svgMarkup,
            errorMessage: result.errorMessage,
            normalizedValue: result.normalizedValue,
        }
    }, [el.barcodeSvg, el.barcodeError, el.barcodeValue, el.width, el.height, rawValue, sampleWhenEmpty, format, el.barcodeBarHeightMm, el.barcodeQuietZoneX, el.barcodeXDimensionMm, el.barcodeFontFamily, el.barcodeDigitGapMm, el.barcodeDigitSizePercent])

    React.useLayoutEffect(() => {
        const root = svgContainer.current
        if (!root || format !== 'ean13') return

        fitEanDigits(root)
        let active = true
        void document.fonts.ready.then(() => {
            if (active) fitEanDigits(root)
        })
        return () => { active = false }
    }, [computed.svgMarkup, el.barcodeOrientation, format])

    if (!computed.svgMarkup) {
        return (
            <div className={`w-full h-full border border-rose-300 bg-rose-50 text-rose-700 flex items-center justify-center text-[10px] font-semibold text-center px-2 ${className}`}>
                {computed.errorMessage || 'Barcode sin datos'}
            </div>
        )
    }

    const isVertical = el.barcodeOrientation === 'vertical'

    if (isVertical && el.height != null && el.width != null) {
        const h = el.height
        const w = el.width
        return (
            <div
                className={`w-full h-full pointer-events-none overflow-hidden bg-transparent flex items-center justify-center ${className}`}
                title={computed.normalizedValue || undefined}
            >
                <div
                    ref={svgContainer}
                    className="flex items-center justify-center bg-transparent shrink-0"
                    style={{
                        width: `${h}px`,
                        height: `${w}px`,
                        transform: 'rotate(90deg)',
                        transformOrigin: 'center',
                    }}
                    dangerouslySetInnerHTML={{ __html: computed.svgMarkup }}
                />
            </div>
        )
    }

    return (
        <div
            className={`w-full h-full pointer-events-none overflow-hidden bg-transparent flex items-center justify-center ${className}`}
            title={computed.normalizedValue || undefined}
        >
            <div
                ref={svgContainer}
                className="w-full h-full flex items-center justify-center bg-transparent"
                dangerouslySetInnerHTML={{ __html: computed.svgMarkup }}
            />
        </div>
    )
}
