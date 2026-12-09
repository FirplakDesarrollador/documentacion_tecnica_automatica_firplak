import { validateBarcodeValue } from '@/lib/export/barcodeUtils'

function readText(value: unknown) {
    return typeof value === 'string' ? value.trim() : ''
}

function readKitRelation(value: unknown) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null

    const relation = value as Record<string, unknown>
    const code = readText(relation.code)
    const description = readText(relation.description)
    const barcode = validateBarcodeValue(readText(relation.barcode), 'ean13')
    if (!code || !description || !barcode.ok) return null

    return { code, description, barcode: barcode.normalizedValue }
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
