import { expandLabelBoxProducts, getLabelBoxRuntimeValues, LABEL_BOX_VARIABLE_KEYS } from '@/lib/engine/labelParts'
import { enrichProductDataWithIcons } from '@/lib/engine/productUtils'
import { getVariableValue } from '@/lib/export/exportUtils'
import { extractPlaceholderVariables } from './catalogScope'
import { extractTemplateVariablesFromElements } from './templateVariables'

/** Marca los datos armados con valores de varios productos: nunca son un producto real. */
export const COMPOSITE_PREVIEW_KEY = '__composite_preview'

export type PreviewRow = Record<string, unknown>

export type LongestPreview = {
    /** Producto real de base, para lo que no se combina (isométrico, QR). */
    base: PreviewRow
    /** Valor más largo de cada variable usada en la plantilla. */
    values: Record<string, string>
    /** Producto del que sale cada icono: el que lo muestra con la leyenda más larga. */
    iconRows: Record<string, PreviewRow>
    rowCount: number
}

type PreviewElement = { type?: string; dataField?: string; caption?: string }

/** Solo indica qué iconos aplican; las imágenes reales se resuelven en el editor. */
const ICON_PROBE: Record<string, string> = {
    'Icono RH Fijo': 'x', 'Icono Canto': 'x', 'Icono Cierre Lento': 'x', 'Icono Extensión Total': 'x',
}

export function getPreviewFields(elements: PreviewElement[]) {
    const iconFields = elements.flatMap(el => el.type === 'dynamic_image' && el.dataField ? [el.dataField] : [])
    const captionFields = elements.flatMap(el => el.type === 'dynamic_image' ? extractPlaceholderVariables(el.caption) : [])
    const fields = [...extractTemplateVariablesFromElements(elements), ...captionFields]
    return {
        fields: [...new Set(fields)].filter(field => !iconFields.includes(field) && !field.startsWith('caption_')),
        iconFields: [...new Set(iconFields)],
    }
}

export function buildLongestPreview(rows: PreviewRow[], fields: string[], iconFields: string[]): LongestPreview | null {
    if (rows.length === 0) return null
    const values: Record<string, string> = {}
    const iconRows: Record<string, PreviewRow> = {}
    const captionLengths: Record<string, number> = {}
    let boxText = ''

    rows.forEach(row => {
        const enriched = enrichProductDataWithIcons(row, ICON_PROBE) as PreviewRow
        const lastBoxText = expandLabelBoxProducts(row).at(-1)?.partes_texto ?? ''
        if (lastBoxText.length > boxText.length) boxText = lastBoxText
        fields.forEach(field => {
            const value = getVariableValue(enriched, field)
            if (value.length > (values[field]?.length ?? 0)) values[field] = value
        })
        iconFields.forEach(field => {
            if (!enriched[`${field}_url`]) return
            const length = String(enriched[`${field}_caption_es`] ?? '').length
            if (length <= (captionLengths[field] ?? -1)) return
            captionLengths[field] = length
            iconRows[field] = row
        })
    })

    // Aunque ningún producto venga en varias cajas, se muestra un ejemplo para validar el espacio.
    values[LABEL_BOX_VARIABLE_KEYS.partesTexto] = boxText || getLabelBoxRuntimeValues(2, 2).partes_texto

    return { base: rows[0], values, iconRows, rowCount: rows.length }
}

/** Une la base ya preparada para el editor con los valores más largos y todos los iconos. */
export function composeLongestPreview(
    preparedBase: PreviewRow,
    preview: LongestPreview,
    assetMap: Record<string, string>,
): PreviewRow {
    const icons = Object.entries(preview.iconRows).flatMap(([field, row]) => (
        Object.entries(enrichProductDataWithIcons(row, assetMap) as PreviewRow).filter(([key]) => key.startsWith(`${field}_`))
    ))
    return { ...preparedBase, ...preview.values, ...Object.fromEntries(icons), [COMPOSITE_PREVIEW_KEY]: true }
}
