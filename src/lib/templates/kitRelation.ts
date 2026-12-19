import { validateBarcodeValue } from '@/lib/export/barcodeUtils'
import { extractTemplateVariablesFromElements } from './templateVariables'

function readText(value: unknown) {
    return typeof value === 'string' ? value.trim() : ''
}

export function readKitRelation(value: unknown) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null

    const relation = value as Record<string, unknown>
    const code = readText(relation.code)
    const description = readText(relation.description)
    const barcode = validateBarcodeValue(readText(relation.barcode), 'ean13')
    if (!code || !description || !barcode.ok) return null

    return { code, description, barcode: barcode.normalizedValue }
}

export type LabelKitRelation = NonNullable<ReturnType<typeof readKitRelation>>

const KIT_LABEL_FIELDS = new Set(['sap_kit_code', 'sap_kit_description', 'sap_kit_barcode'])

export function usesMissingLabelKitData(elements: unknown, context: Record<string, unknown>) {
    // Una regla "mostrar solo si hay kit" pregunta por el kit, pero no lo exige.
    const withoutRules = Array.isArray(elements) ? elements.map(element => ({ ...element, visibleWhen: undefined })) : elements
    return extractTemplateVariablesFromElements(withoutRules)
        .some(key => KIT_LABEL_FIELDS.has(key) && !readText(context[key]))
}

export function resolveKitLabelFields(kitRelation: unknown, storedBarcode: string | null) {
    const kit = readKitRelation(kitRelation)
    const storedValue = readText(storedBarcode) || null
    const productBarcode = kit ? validateBarcodeValue(storedValue, 'ean13') : null
    // Some existing SKU records store the kit EAN in barcode_text for old labels.
    const isKitBarcode = productBarcode?.ok && productBarcode.normalizedValue === kit?.barcode

    return {
        product_barcode: isKitBarcode ? null : storedValue,
        sap_kit_code: kit?.code ?? null,
        sap_kit_description: kit?.description ?? null,
        sap_kit_barcode: kit?.barcode ?? null,
    }
}
