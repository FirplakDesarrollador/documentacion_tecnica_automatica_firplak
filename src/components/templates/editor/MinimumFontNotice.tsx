'use client'

import { AlertTriangle } from 'lucide-react'
import { useSyncExternalStore } from 'react'

/** Letra más pequeña que usan las plantillas: 4 pt, en leyendas de iconos. */
const SMALLEST_TEMPLATE_FONT_PX = 5.3

let cachedMinimum: number | null = null

/** Tamaño real con que el navegador dibuja una letra pedida de 1 px. */
function measureMinimumFontPx(): number {
    const probe = document.createElement('span')
    probe.textContent = 'MMMMMMMMMM'
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;letter-spacing:0;font-family:sans-serif;font-size:100px'
    document.body.append(probe)
    const widthPerPixel = probe.getBoundingClientRect().width / 100
    probe.style.fontSize = '1px'
    const minimum = probe.getBoundingClientRect().width / widthPerPixel
    probe.remove()
    return Math.round(minimum)
}

function getMinimumFontPx(): number {
    cachedMinimum ??= measureMinimumFontPx()
    return cachedMinimum
}

const subscribe = () => () => undefined

/**
 * Un navegador configurado con tamaño mínimo de letra agranda los textos pequeños y
 * deforma la vista previa. La página no puede anularlo, así que se avisa a la persona.
 */
export function MinimumFontNotice() {
    const minimumPx = useSyncExternalStore(subscribe, getMinimumFontPx, () => 0)
    if (minimumPx <= SMALLEST_TEMPLATE_FONT_PX) return null

    return (
        <p role="alert" className="flex shrink-0 items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
            <AlertTriangle className="mt-px size-3.5 shrink-0 text-amber-600" />
            <span>
                Este navegador agranda toda letra menor de {minimumPx} px, por eso la vista previa se ve distinta. La impresión no cambia.
                Para corregirlo, baja el tamaño mínimo de fuente en la configuración del navegador y recarga la página.
            </span>
        </p>
    )
}
