/**
 * Códigos SAP: letra de tipo de artículo + familia (3 letras y 2 dígitos).
 * V = venta, C = compra. La familia del catálogo se guarda sin esa letra.
 */
const PURCHASE_FAMILY_SEGMENT = /^C(?=[A-Z]{3}\d{2}$)/i

/** `VCOC01` -> `COC01`, `CQUA01` -> `QUA01`, `COC01` -> `COC01`. */
export function getCatalogFamilyCode(familySegment: string): string {
    if (/^V/i.test(familySegment)) return familySegment.slice(1)
    return familySegment.replace(PURCHASE_FAMILY_SEGMENT, '')
}
