import 'server-only'

import { dbQuery } from '@/lib/supabase'
import {
    isPrintableDocumentType,
    normalizePrintApplicability,
    normalizePrintDocumentType,
    type PrintApplicability,
    type PrintDocumentType,
    type PrintTemplateOption,
} from '@/lib/templates/printDocumentSelection'

export type { PrintTemplateOption }

type PrintTemplateRow = Omit<PrintTemplateOption, 'print_applicability' | 'document_type'> & {
    document_type: string | null
    print_applicability: unknown
}

const PRINT_TEMPLATE_COLUMNS = `
    t.id, t.name, t.document_type, t.width_mm, t.height_mm, t.orientation, t.print_target,
    t.media_width_mm, t.media_length_mm, t.media_gap_mm, t.active, t.elements_json,
    t.export_formats, t.export_filename_format, t.data_source,
    to_jsonb(t)->>'catalog_scope' AS catalog_scope, t.template_font_family,
    t.brand_scope, t.private_label_client_name,
    t.production_enabled, t.is_print_default, t.print_applicability
`

function mapPrintTemplateRow(row: PrintTemplateRow): PrintTemplateOption {
    return {
        ...row,
        document_type: normalizePrintDocumentType(row.document_type),
        production_enabled: row.production_enabled === true,
        is_print_default: row.is_print_default === true,
        print_applicability: normalizePrintApplicability(row.print_applicability),
    }
}

/**
 * Plantillas que el usuario puede usar en /print: las apagadas solo para administradores y diseñadores,
 * y los tipos que no se imprimen (ficha técnica) para nadie.
 */
export async function loadVisiblePrintTemplates(canSeeDrafts: boolean): Promise<PrintTemplateOption[]> {
    const rows = await dbQuery(
        `SELECT ${PRINT_TEMPLATE_COLUMNS}
         FROM public.plantillas_doc_tec t
         WHERE t.active = true
           ${canSeeDrafts ? '' : 'AND t.production_enabled = true'}
         ORDER BY t.name ASC`
    ) as PrintTemplateRow[]

    return (rows || [])
        .map(mapPrintTemplateRow)
        .filter((template) => isPrintableDocumentType(template.document_type))
}

export type PrintTemplateGate = {
    productionEnabled: boolean
    documentType: PrintDocumentType
    applicability: PrintApplicability
}

export async function getPrintTemplateGate(templateId: string): Promise<PrintTemplateGate | null> {
    const rows = await dbQuery(
        `SELECT production_enabled, document_type, print_applicability
         FROM public.plantillas_doc_tec
         WHERE id = $1 AND active = true
         LIMIT 1`,
        [templateId]
    ) as { production_enabled: boolean | null; document_type: string | null; print_applicability: unknown }[]

    const row = rows?.[0]
    if (!row) return null

    return {
        productionEnabled: row.production_enabled === true,
        documentType: normalizePrintDocumentType(row.document_type),
        applicability: normalizePrintApplicability(row.print_applicability),
    }
}
