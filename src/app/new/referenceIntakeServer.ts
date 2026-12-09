import 'server-only'

import { dbQuery } from '@/lib/supabase'
import type { ParsedCodeResult } from '@/lib/engine/codeParser'
import { intakeRecord, readIntakeFields, usesMarbleIntake, type ReferenceIntakeContext } from '@/lib/engine/referenceIntake'

type CatalogKeys = Pick<ParsedCodeResult, 'familia_code' | 'ref_code' | 'version_code'>

export async function loadReferenceIntake(keys: CatalogKeys): Promise<ReferenceIntakeContext> {
    const rows = keys.familia_code && keys.ref_code ? await dbQuery(`
        SELECT f.product_type, f.manufacturing_process, f.ref_attrs_schema,
               r.id AS reference_id, r.ref_attrs, r.stacking_max, v.version_attrs
        FROM public.families f
        LEFT JOIN public.product_references r ON r.family_code = f.family_code AND r.reference_code = $2
        LEFT JOIN public.product_versions v ON v.reference_id = r.id AND v.version_code = $3
        WHERE f.family_code = $1
    `, [keys.familia_code, keys.ref_code, keys.version_code]) : []
    const row = rows[0]
    const isMarble = usesMarbleIntake(row?.product_type, row?.manufacturing_process)
    return {
        familyExists: !!row,
        referenceExists: !!row?.reference_id,
        stackingMax: row?.stacking_max as number | null | undefined,
        isMarble,
        schema: readIntakeFields(row?.ref_attrs_schema),
        referenceAttrs: intakeRecord(row?.ref_attrs),
        versionAttrs: intakeRecord(row?.version_attrs),
    }
}
