import { loadAllRulesForNamingType } from '@/lib/engine/namingComponents'
import { PrintClient } from '@/components/print/PrintClient'
import { Printer } from 'lucide-react'
import { requirePagePermission } from '@/utils/auth/access'
import { canSeeDraftPrintTemplates } from '@/lib/templates/printDocumentSelection'
import { loadVisiblePrintTemplates } from '@/lib/templates/printTemplatesServer'

export const dynamic = 'force-dynamic'

export default async function PrintPage() {
    const access = await requirePagePermission('module:print')
    const canSeeDraftTemplates = canSeeDraftPrintTemplates(access)

    const templates = await loadVisiblePrintTemplates(canSeeDraftTemplates)
    const rules = await loadAllRulesForNamingType('final_complete_name')

    return (
        <div className="flex flex-col gap-8 pb-10">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-3 mb-1">
                        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 flex items-center gap-3">
                            <div className="w-10 h-10 bg-indigo-100 rounded-xl flex items-center justify-center">
                                <Printer className="w-5 h-5 text-indigo-600" />
                            </div>
                            Impresión
                        </h1>
                        <span className="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600 ring-1 ring-inset ring-slate-200 uppercase tracking-tight">
                            300 DPI
                        </span>
                    </div>
                    <p className="text-slate-500">
                        Elige el tipo de documento, busca el producto por código o descripción y envía a imprimir. La plantilla se asigna automáticamente.
                    </p>
                </div>
            </div>

            <PrintClient
                templates={templates}
                rules={rules}
                canEditAgentUrl={access.isAdmin}
                canUseWebUsb={access.isAdmin}
                canSeeDraftTemplates={canSeeDraftTemplates}
            />
        </div>
    )
}
