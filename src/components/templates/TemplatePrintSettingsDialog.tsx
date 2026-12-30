'use client'

import { useState } from 'react'
import { Loader2, Printer } from 'lucide-react'
import { toast } from 'sonner'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
    getTemplatePrintCoverageAction,
    updateTemplatePrintSettingsAction,
    type TemplatePrintCoverage,
    type TemplatePrintSettingsInput,
} from '@/app/templates/actions'
import {
    buildLabelLayout,
    describePrintApplicability,
    isPrintableDocumentType,
    labelLayoutKey,
    normalizePrintApplicability,
    normalizePrintDocumentType,
    parseLabelLayoutKey,
    PRINT_DOCUMENT_TYPE_OPTIONS,
    type PrintApplicability,
} from '@/lib/templates/printDocumentSelection'
import { cn } from '@/lib/utils'
import { LabelLayoutFields, labelLayoutToDraft, type LabelLayoutDraft } from '@/components/templates/LabelLayoutFields'

export type PrintRuleFamilyOption = {
    code: string
    name: string
    productType: string | null
    useDestination: string | null
}

export type PrintRuleOptions = {
    families: PrintRuleFamilyOption[]
    productTypes: string[]
    useDestinations: string[]
    manufacturingProcesses: string[]
}

type ApplicabilityListKey =
    | 'family_codes'
    | 'product_types'
    | 'use_destinations'
    | 'manufacturing_processes'

interface TemplatePrintSettingsDialogProps {
    id: string
    name: string
    isCoreCatalog: boolean
    documentType: string
    templateWidthMm: number | null
    templateHeightMm: number | null
    productionEnabled: boolean
    isPrintDefault: boolean
    printApplicability: unknown
    ruleOptions: PrintRuleOptions
}

function buildInitialSettings(props: TemplatePrintSettingsDialogProps): TemplatePrintSettingsInput {
    return {
        document_type: normalizePrintDocumentType(props.documentType),
        production_enabled: props.productionEnabled,
        is_print_default: props.isPrintDefault,
        print_applicability: normalizePrintApplicability(props.printApplicability),
    }
}

function draftFromSettings(settings: TemplatePrintSettingsInput): LabelLayoutDraft {
    return labelLayoutToDraft(parseLabelLayoutKey(settings.print_applicability.label_layouts[0]))
}

function ChipToggle({ active, label, title, onClick }: { active: boolean; label: string; title?: string; onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            title={title}
            className={cn(
                'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                active
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700'
            )}
        >
            {label}
        </button>
    )
}

function CoverageSummary({ coverage }: { coverage: TemplatePrintCoverage }) {
    if (coverage.kind === 'dataset') {
        if (coverage.datasets.length === 0) {
            return <p className="text-xs text-amber-700">No tiene bases de datos vinculadas: no aparecerá en Impresión.</p>
        }
        return (
            <ul className="flex flex-col gap-1 text-xs text-slate-600">
                {coverage.datasets.map((dataset) => (
                    <li key={dataset.name}>
                        <strong>{dataset.name}</strong> · {dataset.rows} registros
                        {dataset.sharedWith.length > 0 && (
                            <span className="text-amber-700"> · compartida con {dataset.sharedWith.join(', ')}</span>
                        )}
                    </li>
                ))}
            </ul>
        )
    }

    const { summary } = coverage
    return (
        <div className="flex flex-col gap-1 text-xs text-slate-600">
            <p>
                Aplica a <strong>{summary.matched}</strong> SKU activos; es la predeterminada en <strong>{summary.asDefault}</strong>.
            </p>
            {summary.conflicts.length === 0 ? (
                <p className="text-emerald-700">Sin conflictos: ningún SKU muestra otra plantilla de este tipo.</p>
            ) : (
                <ul className="text-amber-700">
                    {summary.conflicts.map((conflict) => (
                        <li key={conflict.templateId}>
                            Comparte {conflict.count} SKU con «{conflict.name}»
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}

export function TemplatePrintSettingsDialog(props: TemplatePrintSettingsDialogProps) {
    const { id, name, isCoreCatalog, ruleOptions, templateWidthMm, templateHeightMm } = props
    const [open, setOpen] = useState(false)
    const [saving, setSaving] = useState(false)
    const [checking, setChecking] = useState(false)
    const [settings, setSettings] = useState<TemplatePrintSettingsInput>(() => buildInitialSettings(props))
    const [referenceText, setReferenceText] = useState(() => settings.print_applicability.reference_codes.join(', '))
    const [coverage, setCoverage] = useState<TemplatePrintCoverage | null>(null)
    const [layoutDraft, setLayoutDraft] = useState<LabelLayoutDraft>(() => draftFromSettings(settings))

    const applicability = settings.print_applicability
    const isLabel = settings.document_type === 'label'
    const isPrintable = isPrintableDocumentType(settings.document_type)
    const labelLayout = buildLabelLayout(layoutDraft)
    const isLayoutIncomplete = isCoreCatalog && isLabel && Boolean(layoutDraft.panelCount) && labelLayout === null
    const effectiveSettings: TemplatePrintSettingsInput = {
        ...settings,
        print_applicability: {
            ...applicability,
            label_layouts: isCoreCatalog && isLabel && labelLayout ? [labelLayoutKey(labelLayout)] : [],
        },
    }

    function handleOpenChange(nextOpen: boolean) {
        if (nextOpen) {
            const initial = buildInitialSettings(props)
            setSettings(initial)
            setReferenceText(initial.print_applicability.reference_codes.join(', '))
            setLayoutDraft(draftFromSettings(initial))
            setCoverage(null)
        }
        setOpen(nextOpen)
    }

    function updateSettings(patch: Partial<TemplatePrintSettingsInput>) {
        setSettings((prev) => ({ ...prev, ...patch }))
        setCoverage(null)
    }

    function updateApplicability(patch: Partial<PrintApplicability>) {
        updateSettings({ print_applicability: { ...applicability, ...patch } })
    }

    function toggleListValue(key: ApplicabilityListKey, value: string) {
        const current = applicability[key]
        updateApplicability({
            [key]: current.includes(value) ? current.filter((item) => item !== value) : [...current, value],
        })
    }

    function updateLayoutDraft(draft: LabelLayoutDraft) {
        setLayoutDraft(draft)
        setCoverage(null)
    }

    function handleReferenceText(value: string) {
        setReferenceText(value)
        updateApplicability({ reference_codes: normalizePrintApplicability({ reference_codes: value }).reference_codes })
    }

    async function checkCoverage() {
        setChecking(true)
        const res = await getTemplatePrintCoverageAction(id, effectiveSettings)
        setChecking(false)
        if (res.success) {
            setCoverage(res.coverage)
        } else {
            toast.error('No se pudo calcular la cobertura: ' + res.error)
        }
    }

    async function save() {
        setSaving(true)
        const res = await updateTemplatePrintSettingsAction(id, effectiveSettings)
        setSaving(false)
        if (res.success) {
            toast.success('Configuración de impresión guardada')
            setOpen(false)
        } else {
            toast.error('Error al guardar: ' + res.error)
        }
    }

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogTrigger render={
                <Button
                    variant="ghost"
                    size="sm"
                    title="Configurar impresión en producción"
                    className="font-semibold text-slate-500 hover:text-indigo-600 hover:bg-slate-100"
                >
                    <Printer className="h-4 w-4" />
                </Button>
            } />
            <DialogContent className="sm:max-w-2xl max-h-[85dvh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Impresión en producción</DialogTitle>
                    <DialogDescription>
                        {name}: define en qué tipo de documento aparece y a qué productos aplica, para que el operario no tenga que elegir plantilla.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex flex-col gap-5 py-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="flex flex-col gap-2">
                            <Label htmlFor={`doc-type-${id}`}>Tipo de documento</Label>
                            <select
                                id={`doc-type-${id}`}
                                value={settings.document_type}
                                onChange={(e) => updateSettings({ document_type: normalizePrintDocumentType(e.target.value) })}
                                className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                            >
                                {PRINT_DOCUMENT_TYPE_OPTIONS.map((option) => (
                                    <option key={option.value} value={option.value}>{option.label}</option>
                                ))}
                            </select>
                        </div>
                        <div className="flex flex-col gap-2 justify-end">
                            {isPrintable ? (
                                <label className="flex items-center gap-2 text-sm text-slate-700">
                                    <input
                                        type="checkbox"
                                        checked={settings.production_enabled}
                                        onChange={(e) => updateSettings({ production_enabled: e.target.checked })}
                                        className="h-4 w-4 accent-indigo-600"
                                    />
                                    Habilitada para producción
                                </label>
                            ) : (
                                <p className="text-sm text-slate-500">Solo descarga: no aparece en Impresión.</p>
                            )}
                            <label className="flex items-center gap-2 text-sm text-slate-700">
                                <input
                                    type="checkbox"
                                    checked={settings.is_print_default}
                                    onChange={(e) => updateSettings({ is_print_default: e.target.checked })}
                                    className="h-4 w-4 accent-indigo-600"
                                />
                                Predeterminada si empata con otra
                            </label>
                        </div>
                    </div>

                    {isCoreCatalog ? (
                        <div className="flex flex-col gap-4 rounded-lg border border-slate-200 p-4">
                            <div>
                                <p className="text-sm font-semibold text-slate-800">Aplica a</p>
                                <p className="text-xs text-slate-500">
                                    Sin selección aplica a todo su alcance de marca. Si hay varias plantillas, gana la regla más específica: referencia, distribución de franjas, familia, proceso de fabricación, destino de uso y tipo de producto.
                                </p>
                            </div>

                            <div className="flex flex-col gap-2">
                                <Label>Tipos de producto</Label>
                                <div className="flex flex-wrap gap-1.5">
                                    {ruleOptions.productTypes.map((value) => (
                                        <ChipToggle
                                            key={value}
                                            label={value}
                                            active={applicability.product_types.includes(value)}
                                            onClick={() => toggleListValue('product_types', value)}
                                        />
                                    ))}
                                </div>
                            </div>

                            <div className="flex flex-col gap-2">
                                <Label>Procesos de fabricación</Label>
                                <div className="flex flex-wrap gap-1.5">
                                    {ruleOptions.manufacturingProcesses.map((value) => (
                                        <ChipToggle
                                            key={value}
                                            label={value}
                                            active={applicability.manufacturing_processes.includes(value)}
                                            onClick={() => toggleListValue('manufacturing_processes', value)}
                                        />
                                    ))}
                                </div>
                            </div>

                            {isLabel && (
                                <LabelLayoutFields
                                    id={id}
                                    draft={layoutDraft}
                                    layout={labelLayout}
                                    templateWidthMm={templateWidthMm}
                                    templateHeightMm={templateHeightMm}
                                    onChange={updateLayoutDraft}
                                />
                            )}

                            <div className="flex flex-col gap-2">
                                <Label>Destinos de uso</Label>
                                <div className="flex flex-wrap gap-1.5">
                                    {ruleOptions.useDestinations.map((value) => (
                                        <ChipToggle
                                            key={value}
                                            label={value}
                                            active={applicability.use_destinations.includes(value)}
                                            onClick={() => toggleListValue('use_destinations', value)}
                                        />
                                    ))}
                                </div>
                            </div>

                            <div className="flex flex-col gap-2">
                                <Label>Familias</Label>
                                <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                                    {ruleOptions.families.map((family) => (
                                        <ChipToggle
                                            key={family.code}
                                            label={family.code}
                                            title={`${family.name}${family.productType ? ` · ${family.productType}` : ''}`}
                                            active={applicability.family_codes.includes(family.code)}
                                            onClick={() => toggleListValue('family_codes', family.code)}
                                        />
                                    ))}
                                </div>
                            </div>

                            <div className="flex flex-col gap-2">
                                <Label htmlFor={`refs-${id}`}>Referencias (códigos separados por coma)</Label>
                                <Input
                                    id={`refs-${id}`}
                                    value={referenceText}
                                    onChange={(e) => handleReferenceText(e.target.value)}
                                    placeholder="BAN05-0001, BAN12-0003"
                                />
                            </div>

                            <p className="text-xs text-slate-500">
                                Resumen: <span className="font-medium text-slate-700">{describePrintApplicability(effectiveSettings.print_applicability)}</span>
                            </p>
                        </div>
                    ) : (
                        <p className="rounded-lg border border-slate-200 p-4 text-xs text-slate-500">
                            Esta plantilla usa bases de datos externas: aplica a los registros de las bases vinculadas en Bases de datos.
                        </p>
                    )}

                    <div className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3">
                        <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Cobertura y conflictos</p>
                            <Button type="button" variant="outline" size="sm" onClick={checkCoverage} disabled={checking || isLayoutIncomplete}>
                                {checking && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                                Calcular
                            </Button>
                        </div>
                        {coverage ? (
                            <CoverageSummary coverage={coverage} />
                        ) : (
                            <p className="text-xs text-slate-400">
                                Calcula para ver cuántos registros cubre y si comparte registros con otras plantillas productivas del mismo tipo.
                            </p>
                        )}
                    </div>
                </div>

                <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={saving}>
                        Cancelar
                    </Button>
                    <Button type="button" onClick={save} disabled={saving || isLayoutIncomplete}>
                        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Guardar
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
