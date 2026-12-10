'use client'

import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'
import type { GenerateProduct } from '@/components/generate/GenerateProductTable'

export type PrintRecordRowState = {
    templateName: string | null
    alternativeCount: number
    isDraftTemplate: boolean
    disabledReason: string | null
}

interface PrintRecordTableProps {
    records: GenerateProduct[]
    rowStates: Map<string, PrintRecordRowState>
    selectedIds: string[]
    onToggle: (id: string) => void
    onToggleAll: () => void
}

function getRecordText(record: GenerateProduct, key: string): string {
    const value = record[key]
    return typeof value === 'string' ? value : ''
}

export function PrintRecordTable({ records, rowStates, selectedIds, onToggle, onToggleAll }: PrintRecordTableProps) {
    const selectableRecords = records.filter((record) => !rowStates.get(record.id)?.disabledReason)
    const allSelected = selectableRecords.length > 0 && selectableRecords.every((record) => selectedIds.includes(record.id))
    const someSelected = records.some((record) => selectedIds.includes(record.id))

    return (
        <div className="overflow-x-auto bg-white border border-slate-200 rounded-xl">
            <Table className="w-full table-fixed">
                <TableHeader>
                    <TableRow className="bg-slate-50/80">
                        <TableHead className="w-10">
                            <Checkbox
                                checked={allSelected ? true : someSelected ? ('indeterminate' as unknown as boolean) : false}
                                onCheckedChange={onToggleAll}
                                aria-label="Seleccionar todos los compatibles"
                            />
                        </TableHead>
                        <TableHead className="w-44">Código</TableHead>
                        <TableHead>Nombre / Descripción</TableHead>
                        <TableHead className="w-40">Color</TableHead>
                        <TableHead className="w-48">Origen</TableHead>
                        <TableHead className="w-64">Plantilla</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {records.map((record) => {
                        const state = rowStates.get(record.id)
                        const isSelected = selectedIds.includes(record.id)
                        const disabledReason = state?.disabledReason ?? null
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
                                <TableCell className="font-mono font-semibold text-slate-800 text-sm whitespace-normal break-all">
                                    {record.code}
                                </TableCell>
                                <TableCell className="text-slate-600 text-sm whitespace-normal break-words">
                                    {record.final_name_es || <span className="text-slate-400 italic">Sin nombre</span>}
                                </TableCell>
                                <TableCell className="text-slate-500 text-xs font-medium uppercase whitespace-normal break-words">
                                    {record.color_name || record.color_code || '—'}
                                </TableCell>
                                <TableCell className="text-slate-500 text-xs whitespace-normal break-words">
                                    {getRecordText(record, 'print_origin') || '—'}
                                </TableCell>
                                <TableCell className="text-xs whitespace-normal break-words">
                                    {disabledReason && !isSelected ? (
                                        <span className="text-amber-600">{disabledReason}</span>
                                    ) : state?.templateName ? (
                                        <span className="text-slate-700 font-medium">
                                            {state.templateName}
                                            {state.alternativeCount > 0 && (
                                                <span className="ml-1 text-slate-400 font-normal">(+{state.alternativeCount} opción{state.alternativeCount > 1 ? 'es' : ''})</span>
                                            )}
                                            {state.isDraftTemplate && (
                                                <span className="ml-1 text-amber-600 font-normal">· borrador</span>
                                            )}
                                        </span>
                                    ) : (
                                        <span className="text-slate-400">—</span>
                                    )}
                                </TableCell>
                            </TableRow>
                        )
                    })}
                </TableBody>
            </Table>
        </div>
    )
}
