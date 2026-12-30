import { dbQuery } from '@/lib/supabase'
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import Link from 'next/link'
import { NewTemplateDialog } from '@/components/templates/NewTemplateDialog'
import { DeleteTemplateButton } from '@/components/templates/DeleteTemplateButton'
import { DuplicateTemplateDialog } from '@/components/templates/DuplicateTemplateDialog'
import { EditTemplateDialog } from '@/components/templates/EditTemplateDialog'
import { TemplateProductionToggle } from '@/components/templates/TemplateProductionToggle'
import {
  TemplatePrintSettingsDialog,
  type PrintRuleOptions,
} from '@/components/templates/TemplatePrintSettingsDialog'
import {
  describePrintApplicability,
  getPrintDocumentTypeLabel,
  hasPrintApplicabilityRules,
  isPrintableDocumentType,
  normalizePrintApplicability,
  normalizePrintDocumentType,
} from '@/lib/templates/printDocumentSelection'
import {
  getCatalogScopeLabel,
  isCoreCatalogDataSource,
  normalizeCatalogScope,
} from '@/lib/templates/catalogScope'

interface TemplateRow {
  id: string
  name: string
  document_type: string
  width_mm: number
  height_mm: number
  orientation: string
  print_target?: string
  media_width_mm?: number | null
  media_length_mm?: number | null
  version: string
  active: boolean
  data_source: string
  catalog_scope?: string | null
  production_enabled?: boolean | null
  is_print_default?: boolean | null
  print_applicability?: unknown
}

type FamilyRuleRow = {
  family_code: string | null
  family_name: string | null
  product_type: string | null
  use_destination: string | null
  manufacturing_process: string | null
}

function uniqueSorted(values: (string | null)[]): string[] {
  return Array.from(new Set(values.map((value) => String(value || '').trim().toUpperCase()).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, 'es'))
}

async function loadPrintRuleOptions(): Promise<PrintRuleOptions> {
  const rows = await dbQuery(
    `SELECT family_code, family_name, product_type, use_destination, manufacturing_process
     FROM public.families
     ORDER BY family_code ASC`
  ) as FamilyRuleRow[]

  return {
    families: (rows || [])
      .filter((row) => row.family_code)
      .map((row) => ({
        code: String(row.family_code).trim().toUpperCase(),
        name: row.family_name || '',
        productType: row.product_type,
        useDestination: row.use_destination,
      })),
    productTypes: uniqueSorted((rows || []).map((row) => row.product_type)),
    useDestinations: uniqueSorted((rows || []).map((row) => row.use_destination)),
    manufacturingProcesses: uniqueSorted((rows || []).map((row) => row.manufacturing_process)),
  }
}

/** Postgres devuelve numeric como texto; el diálogo necesita número para validar franjas. */
function toMillimeters(value: unknown): number | null {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

function formatVersion(version: unknown): string {
    const v = String(version ?? '1.0.0')
    const parts = v.split('.')
    if (parts.length === 3 && parts[1] === '0' && parts[2] === '0') {
        return `v${parts[0]}`
    }
    return `v${v}`
}

function getTemplateCatalogScopeLabel(template: TemplateRow): string | null {
    if (!isCoreCatalogDataSource(template.data_source)) return null
    return getCatalogScopeLabel(normalizeCatalogScope(template.catalog_scope))
}

export default async function TemplatesPage() {
    const [templates, printRuleOptions] = await Promise.all([
        dbQuery(`SELECT * FROM public.plantillas_doc_tec ORDER BY created_at ASC`).then((rows) => rows || []),
        loadPrintRuleOptions(),
    ])

    return (
        <div className="flex flex-col gap-8">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div>
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">Diseñador de Plantillas</h1>
                    <p className="text-slate-500 mt-2 text-sm max-w-2xl">
                        Gestiona la estructura visual y las variables de datos para cada tipo de documento generado.
                    </p>
                </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <NewTemplateDialog />
                </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <Table>
                        <TableHeader className="bg-slate-50/50">
                            <TableRow>
                                <TableHead className="uppercase tracking-wider text-[10px] font-bold text-slate-500">Nombre de Plantilla</TableHead>
                                <TableHead className="uppercase tracking-wider text-[10px] font-bold text-slate-500">Tipo de Doc</TableHead>
                                <TableHead className="uppercase tracking-wider text-[10px] font-bold text-slate-500">Alcance</TableHead>
                                <TableHead className="uppercase tracking-wider text-[10px] font-bold text-slate-500">Dimensiones (mm)</TableHead>
                                <TableHead className="uppercase tracking-wider text-[10px] font-bold text-slate-500">Versión</TableHead>
                                <TableHead className="uppercase tracking-wider text-[10px] font-bold text-slate-500">Estado</TableHead>
                                <TableHead className="uppercase tracking-wider text-[10px] font-bold text-slate-500">Impresión</TableHead>
                                <TableHead className="text-right uppercase tracking-wider text-[10px] font-bold text-slate-500">Acciones</TableHead>
                            </TableRow>
                        </TableHeader>
                    <TableBody>
                        {templates.length === 0 ? (
                            <TableRow>
                                <TableCell colSpan={8} className="h-24 text-center">
                                    No se encontraron plantillas.
                                </TableCell>
                            </TableRow>
                        ) : (
                            templates.map((template: TemplateRow) => {
                                const catalogScopeLabel = getTemplateCatalogScopeLabel(template)
                                const printApplicability = normalizePrintApplicability(template.print_applicability)
                                const isCoreTemplate = isCoreCatalogDataSource(template.data_source)

                                return (
                                <TableRow key={template.id}>
                                    <TableCell className="font-medium">{template.name}</TableCell>
                                    <TableCell>{getPrintDocumentTypeLabel(template.document_type)}</TableCell>
                                    <TableCell>
                                        {catalogScopeLabel ? (
                                            <Badge variant="secondary" className="text-[10px] font-bold uppercase tracking-tight">
                                                {catalogScopeLabel}
                                            </Badge>
                                        ) : (
                                            <Badge variant="outline" className="text-[10px] font-bold uppercase tracking-tight">
                                                No aplica
                                            </Badge>
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        {template.width_mm}mm x {template.height_mm}mm
                                        {template.print_target === 'agent_3nstar' && template.media_width_mm && template.media_length_mm
                                            ? ` (3nStar ${template.media_width_mm}x${template.media_length_mm}mm)`
                                            : ` (${template.orientation})`}
                                    </TableCell>
                                    <TableCell>
                                        <Badge className="bg-slate-50 text-slate-500 ring-1 ring-slate-500/10 hover:bg-slate-50 text-[10px] px-2 py-0.5 font-bold uppercase tracking-tight">{formatVersion(template.version)}</Badge>
                                    </TableCell>
                                    <TableCell>
                                        {template.active ? (
                                            <Badge className="bg-emerald-50 text-emerald-700 ring-1 ring-emerald-700/10 hover:bg-emerald-50 text-[10px] px-2 py-0.5 font-bold uppercase tracking-tight">Activa</Badge>
                                        ) : (
                                            <Badge className="bg-slate-50 text-slate-400 ring-1 ring-slate-400/10 hover:bg-slate-50 text-[10px] px-2 py-0.5 font-bold uppercase tracking-tight">Inactiva</Badge>
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        <div className="flex flex-col items-start gap-1">
                                            {isPrintableDocumentType(normalizePrintDocumentType(template.document_type)) ? (
                                                <TemplateProductionToggle id={template.id} enabled={template.production_enabled === true} />
                                            ) : (
                                                <span className="text-xs text-slate-500">Solo descarga</span>
                                            )}
                                            {isCoreTemplate && hasPrintApplicabilityRules(printApplicability) && (
                                                <span className="max-w-[220px] text-[10px] leading-tight text-slate-500">
                                                    {describePrintApplicability(printApplicability)}
                                                </span>
                                            )}
                                            {template.is_print_default && (
                                                <span className="text-[10px] font-semibold text-indigo-600">Predeterminada</span>
                                            )}
                                        </div>
                                    </TableCell>
                                    <TableCell className="text-right">
                                        <div className="flex items-center justify-end gap-2">
                                            <Link href={`/templates/builder?id=${template.id}`}>
                                                <Button variant="ghost" size="sm" className="font-semibold text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50">Configurar</Button>
                                            </Link>
                                            <TemplatePrintSettingsDialog
                                                id={template.id}
                                                name={template.name}
                                                isCoreCatalog={isCoreTemplate}
                                                documentType={template.document_type}
                                                templateWidthMm={toMillimeters(template.width_mm)}
                                                templateHeightMm={toMillimeters(template.height_mm)}
                                                productionEnabled={template.production_enabled === true}
                                                isPrintDefault={template.is_print_default === true}
                                                printApplicability={template.print_applicability}
                                                ruleOptions={printRuleOptions}
                                            />
                                            <EditTemplateDialog
                                                id={template.id}
                                                currentName={template.name}
                                                currentWidth={template.width_mm}
                                                currentHeight={template.height_mm}
                                                currentDataSource={template.data_source}
                                                currentCatalogScope={normalizeCatalogScope(template.catalog_scope)}
                                            />
                                            <DuplicateTemplateDialog 
                                                id={template.id} 
                                                originalName={template.name} 
                                                originalDataSource={template.data_source} 
                                                originalWidth={template.width_mm}
                                                originalHeight={template.height_mm}
                                            />
                                            <DeleteTemplateButton id={template.id} />
                                        </div>
                                    </TableCell>
                                </TableRow>
                                )
                            })
                        )}
                    </TableBody>
                </Table>
            </div>
        </div>
    )
}
