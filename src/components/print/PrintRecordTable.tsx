'use client'

import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'
import { Eye } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'
import type { GenerateProduct } from '@/components/generate/GenerateProductTable'

export type PrintRecordRowState = {
    templateId: string | null
    sizeLabel: string | null
    disabledReason: string | null
    /** Problema propio del registro; no incluye "usa otra plantilla", que solo afecta a la tanda. */
    recordIssue: string | null
}

interface PrintRecordTableProps {
    records: GenerateProduct[]
    rowStates: Map<string, PrintRecordRowState>
    selectedIds: string[]
    onToggle: (id: string) => void
    onToggleAll: () => void
    onPreview: (record: GenerateProduct, templateId: string) => void
}

function getRecordText(record: GenerateProduct, key: string): string {
    const value = record[key]
    return typeof value === 'string' ? value : ''
}

// Todas las columnas comparten tipografía; solo el código se distingue, porque es el dato que se busca.
const TEXT_CELL_CLASS = 'px-2 text-[13px] font-normal text-slate-600 whitespace-normal break-words'

const CATALOG_CODE_PATTERN = /^[^-\s]+(?:-[^-\s]+){3}$/

/** Con poco espacio, el código de catálogo se apila por segmentos (familia, referencia, versión, color). */
function RecordCode({ code }: { code: string }) {
    if (!CATALOG_CODE_PATTERN.test(code)) return <span className="[overflow-wrap:anywhere]">{code}</span>

    const segments = code.split('-')
    return segments.map((segment, index) => (
        <span key={index} className="block whitespace-nowrap @5xl:inline">
            {segment}{index < segments.length - 1 ? '-' : ''}
        </span>
    ))
}

export function PrintRecordTable({ records, rowStates, selectedIds, onToggle, onToggleAll, onPreview }: PrintRecordTableProps) {
    const selectableRecords = records.filter((record) => !rowStates.get(record.id)?.disabledReason)
    const allSelected = selectableRecords.length > 0 && selectableRecords.every((record) => selectedIds.includes(record.id))
    const someSelected = records.some((record) => selectedIds.includes(record.id))

    return (
        <div className="@container overflow-x-auto bg-white border border-slate-200 rounded-xl">
            <Table className="w-full min-w-[44rem] table-fixed">
                <TableHeader>
                    <TableRow className="bg-slate-50/80">
                        <TableHead className="w-10">
                            <Checkbox
                                checked={allSelected ? true : someSelected ? ('indeterminate' as unknown as boolean) : false}
                                onCheckedChange={onToggleAll}
                                aria-label="Seleccionar todos los compatibles"
                            />
                        </TableHead>
                        <TableHead className="w-24 px-2 @5xl:w-48">Código</TableHead>
                        <TableHead className="px-2">Nombre / Descripción</TableHead>
                        <TableHead className="w-28 px-2 @5xl:w-36">Color</TableHead>
                        <TableHead className="w-[7.5rem] px-2">Marca</TableHead>
                        <TableHead className="w-28 px-2">Tamaño</TableHead>
                        <TableHead className="w-14 px-2"><span className="sr-only">Vista previa</span></TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {records.map((record) => {
                        const state = rowStates.get(record.id)
                        const isSelected = selectedIds.includes(record.id)
                        const disabledReason = state?.disabledReason ?? null
                        const previewTemplateId = state?.templateId ?? null
                        const isDisabled = Boolean(disabledReason) && !isSelected

                        return (
                            <TableRow
                                key={record.id}
                                className={cn(
                                    'transition-colors',
                                    isDisabled
                                        ? 'bg-slate-50/70 text-slate-400'
                                        : isSelected
                                            ? 'bg-indigo-50/60 hover:bg-indigo-50'
                                            : 'hover:bg-slate-50/60'
                                )}
                                title={disabledReason ?? undefined}
                            >
                                <TableCell>
                                    <Checkbox
                                        checked={isSelected}
                                        onCheckedChange={() => onToggle(record.id)}
                                        disabled={isDisabled}
                                        aria-label={`Seleccionar ${record.code}`}
                                    />
                                </TableCell>
                                <TableCell className="px-2 font-mono font-semibold text-slate-800 text-sm whitespace-normal">
                                    <RecordCode code={record.code} />
                                </TableCell>
                                <TableCell className={TEXT_CELL_CLASS}>
                                    {record.final_name_es || <span className="text-slate-400 italic">Sin nombre</span>}
                                    {isDisabled && <span className="mt-0.5 block text-xs text-amber-600">{disabledReason}</span>}
                                </TableCell>
                                <TableCell className={cn(TEXT_CELL_CLASS, 'uppercase')}>
                                    {record.color_name || record.color_code || '—'}
                                </TableCell>
                                <TableCell className={cn(TEXT_CELL_CLASS, 'uppercase')}>
                                    {getRecordText(record, 'print_brand') || '—'}
                                </TableCell>
                                <TableCell className={cn(TEXT_CELL_CLASS, 'whitespace-nowrap')}>
                                    {state?.sizeLabel ?? '—'}
                                </TableCell>
                                <TableCell className="px-2 text-center">
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-sm"
                                        disabled={!previewTemplateId}
                                        onClick={() => { if (previewTemplateId) onPreview(record, previewTemplateId) }}
                                        aria-label={`Ver vista previa de ${record.code}`}
                                        title="Ver vista previa"
                                        className="text-slate-500 hover:text-indigo-600"
                                    >
                                        <Eye className="w-4 h-4" />
                                    </Button>
                                </TableCell>
                            </TableRow>
                        )
                    })}
                </TableBody>
            </Table>
        </div>
    )
}
