import type { SapEntityPayload, SapWithholdingAssignment } from './serviceLayer'

function isSapFlagEnabled(value: unknown): boolean {
  return value === true || value === 'tYES' || value === 'YES'
}

/** Only sales items can be subject to withholding; any other item is created with it turned off. */
export function sapSalesWithholdingFields(sourceItem: SapEntityPayload): SapEntityPayload {
  return {
    WTLiable: isSapFlagEnabled(sourceItem.SalesItem) ? sourceItem.WTLiable : 'tNO',
  }
}

export function sapItemRequiresWithholding(item: SapEntityPayload): boolean {
  return isSapFlagEnabled(item.SalesItem) && isSapFlagEnabled(item.WTLiable)
}

/** Explains why the source withholdings cannot be copied, or null when they can. */
export function withholdingCopyBlocker(
  sourceItem: SapEntityPayload,
  sourceItemCode: string,
  assignments: SapWithholdingAssignment[],
): string | null {
  if (!sapItemRequiresWithholding(sourceItem) || assignments.length > 0) return null
  return `El artículo origen ${sourceItemCode} exige retención, pero SAP no expuso códigos, tarifas o vigencias asignados. La creación fue bloqueada.`
}

function withholdingKeys(assignments: SapWithholdingAssignment[]): string[] {
  return assignments.map(assignment => `${assignment.U_WTCode}|${assignment.U_WTName}`)
}

export type WithholdingDifferences = { missing: string[]; extra: string[] }

export function diffWithholdingAssignments(
  expected: SapWithholdingAssignment[],
  actual: SapWithholdingAssignment[],
): WithholdingDifferences {
  const extra = withholdingKeys(actual)
  const missing = withholdingKeys(expected).filter(key => {
    const index = extra.indexOf(key)
    if (index < 0) return true
    extra.splice(index, 1)
    return false
  })
  return { missing, extra }
}

export function withholdingAssignmentsMatch(
  expected: SapWithholdingAssignment[],
  actual: SapWithholdingAssignment[],
): boolean {
  const { missing, extra } = diffWithholdingAssignments(expected, actual)
  return missing.length === 0 && extra.length === 0
}
