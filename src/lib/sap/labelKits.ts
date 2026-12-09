import { readKitRelation, type LabelKitRelation } from '@/lib/templates/kitRelation'
import { getSapItem, getSapProductTreeUsages } from './serviceLayer'

export type LabelKitLookup = { status: 'ready'; kits: LabelKitRelation[] } | { status: 'pending' }

export function normalizeLabelKitSku(value: string) {
    const sku = value.trim().toUpperCase()
    if (!/^[VCP][A-Z0-9]{5}-[A-Z0-9]{4}-[A-Z0-9]{3}-\d{4}$/.test(sku)) {
        throw new Error('Ingresa el SKU completo para consultar el kit.')
    }
    return sku
}

export async function lookupLabelKits(sku: string): Promise<LabelKitLookup> {
    const deadline = AbortSignal.timeout(12_000)
    return Promise.race([
        readLabelKits(sku, deadline),
        new Promise<LabelKitLookup>(resolve => {
            deadline.addEventListener('abort', () => resolve({ status: 'pending' }), { once: true })
        }),
    ])
}

async function readLabelKits(sku: string, deadline: AbortSignal): Promise<LabelKitLookup> {
    try {
        const usages = await getSapProductTreeUsages(sku, { timeoutMs: 8000 })
        const kits: LabelKitRelation[] = []
        for (const usage of usages) {
            deadline.throwIfAborted()
            if (usage.treeType !== 'S' && usage.treeType !== 'iSalesTree') continue
            const item = await getSapItem(usage.treeCode, ['ItemCode', 'ItemName', 'BarCode', 'Valid', 'Frozen'])
            if (item.Valid === 'tNO' || item.Frozen === 'tYES') continue
            const barcode = typeof item.BarCode === 'string' ? item.BarCode.trim() : ''
            const fullItem = barcode ? null : await getSapItem(usage.treeCode)
            const collection = Array.isArray(fullItem?.ItemBarCodeCollection)
                ? fullItem.ItemBarCodeCollection.flatMap((entry: unknown) => {
                    if (!entry || typeof entry !== 'object' || !('Barcode' in entry) || typeof entry.Barcode !== 'string') return []
                    return [entry.Barcode.trim()]
                }).filter(Boolean)
                : []
            const barcodes = [...new Set(collection)]
            const kit = readKitRelation({
                code: usage.treeCode,
                description: item.ItemName || usage.productDescription,
                barcode: barcode || (barcodes.length === 1 ? barcodes[0] : null),
            })
            if (!kit) return { status: 'pending' }
            kits.push(kit)
        }
        return { status: 'ready', kits }
    } catch (error) {
        console.warn('No se pudo verificar el kit del SKU en SAP', { sku, error: error instanceof Error ? error.name : 'unknown' })
        return { status: 'pending' }
    }
}
