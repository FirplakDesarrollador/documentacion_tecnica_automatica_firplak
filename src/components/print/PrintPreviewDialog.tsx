'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import Image from 'next/image'
import { Loader2, Printer, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'

export type PrintPreviewSheet = {
    blob: Blob
    caption: string | null
}

type PrintPreviewInfo = {
    title: string
    description: string
    note: string | null
}

type PrintPreviewState = PrintPreviewInfo & {
    open: boolean
    loading: boolean
    error: string | null
    images: { url: string; caption: string | null }[]
}

const CLOSED_PREVIEW: PrintPreviewState = {
    open: false,
    loading: false,
    title: '',
    description: '',
    note: null,
    error: null,
    images: [],
}

export function usePrintPreview() {
    const [preview, setPreview] = useState<PrintPreviewState>(CLOSED_PREVIEW)
    // Cerrar o abrir otra fila invalida el render en curso, para no mostrar la etiqueta equivocada.
    const requestIdRef = useRef(0)
    const objectUrlsRef = useRef<string[]>([])

    const releaseUrls = useCallback(() => {
        objectUrlsRef.current.forEach(url => URL.revokeObjectURL(url))
        objectUrlsRef.current = []
    }, [])

    useEffect(() => () => {
        requestIdRef.current += 1
        releaseUrls()
    }, [releaseUrls])

    const openPreview = async (info: PrintPreviewInfo, loadSheets: () => Promise<PrintPreviewSheet[]>) => {
        const requestId = ++requestIdRef.current
        releaseUrls()
        setPreview({ ...info, open: true, loading: true, error: null, images: [] })

        try {
            const sheets = await loadSheets()
            if (requestId !== requestIdRef.current) return
            const images = sheets.map(sheet => ({ url: URL.createObjectURL(sheet.blob), caption: sheet.caption }))
            objectUrlsRef.current = images.map(image => image.url)
            setPreview(prev => ({ ...prev, loading: false, images }))
        } catch (err: unknown) {
            if (requestId !== requestIdRef.current) return
            const error = (err as Error)?.message || 'No se pudo generar la vista previa'
            setPreview(prev => ({ ...prev, loading: false, error }))
        }
    }

    const closePreview = () => {
        requestIdRef.current += 1
        setPreview(prev => ({ ...prev, open: false }))
    }

    return { preview, openPreview, closePreview }
}

interface PrintPreviewDialogProps {
    preview: PrintPreviewState
    onClose: () => void
    actions: ReactNode
}

export function PrintPreviewDialog({ preview, onClose, actions }: PrintPreviewDialogProps) {
    return (
        <Dialog open={preview.open} onOpenChange={(open) => { if (!open) onClose() }}>
            <DialogContent className="flex max-h-[85dvh] flex-col overflow-hidden sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle className="break-words">{preview.title}</DialogTitle>
                    <DialogDescription>{preview.description}</DialogDescription>
                </DialogHeader>

                <div className="min-h-48 flex-1 overflow-y-auto rounded-lg bg-slate-100 p-4">
                    <div className="flex min-h-40 flex-col items-center justify-center gap-4">
                    {preview.loading ? (
                        <div className="flex flex-col items-center gap-2 text-slate-500" role="status">
                            <Loader2 className="w-7 h-7 animate-spin text-indigo-500" />
                            Generando vista previa...
                        </div>
                    ) : preview.error ? (
                        <p className="flex items-center gap-2 text-red-600" role="alert">
                            <XCircle className="w-4 h-4 shrink-0" />
                            {preview.error}
                        </p>
                    ) : preview.images.map(image => (
                        <figure key={image.url} className="flex flex-col items-center gap-1.5">
                            <Image
                                src={image.url}
                                alt={`Vista previa de ${preview.title}`}
                                width={800}
                                height={400}
                                unoptimized
                                className="h-auto max-h-[52dvh] w-auto max-w-full border border-slate-200 bg-white shadow-sm"
                            />
                            {image.caption && <figcaption className="text-xs text-slate-500">{image.caption}</figcaption>}
                        </figure>
                    ))}
                    </div>
                </div>

                {preview.note && <p className="text-xs text-slate-500">{preview.note}</p>}
                {actions}
            </DialogContent>
        </Dialog>
    )
}

interface PrintPreviewActionsProps {
    /** null cuando la etiqueta no lleva OF. */
    ofNumber: string | null
    sizeLabel: string | null
    copies: number
    maxCopies: number
    issue: string | null
    disabled: boolean
    printing: boolean
    onOfNumberChange: (value: string) => void
    onCopiesChange: (value: string) => void
    onPrint: () => void
}

export function PrintPreviewActions({
    ofNumber,
    sizeLabel,
    copies,
    maxCopies,
    issue,
    disabled,
    printing,
    onOfNumberChange,
    onCopiesChange,
    onPrint,
}: PrintPreviewActionsProps) {
    return (
        <div className="flex flex-col gap-2 border-t border-slate-200 pt-3">
            <div className="flex flex-wrap items-center gap-3">
                {ofNumber !== null && (
                    <label className="flex items-center gap-2 text-slate-600">
                        OF:
                        <Input
                            type="text"
                            inputMode="numeric"
                            placeholder="0000"
                            value={ofNumber}
                            disabled={printing}
                            onChange={(event) => onOfNumberChange(event.target.value)}
                            className="h-9 w-20 text-center"
                        />
                    </label>
                )}
                <label className="flex items-center gap-2 text-slate-600">
                    Copias:
                    <Input
                        type="number"
                        min={1}
                        max={maxCopies}
                        value={copies}
                        disabled={printing}
                        onFocus={(event) => event.target.select()}
                        onChange={(event) => onCopiesChange(event.target.value)}
                        className="h-9 w-20 text-center"
                    />
                </label>
                {sizeLabel && (
                    <span className="ml-auto whitespace-nowrap text-sm font-semibold text-slate-800">Tamaño: {sizeLabel}</span>
                )}
                <Button
                    type="button"
                    onClick={onPrint}
                    disabled={disabled || printing || issue !== null}
                    className={cn('bg-indigo-600 text-white shadow-sm hover:bg-indigo-700', !sizeLabel && 'ml-auto')}
                >
                    {printing
                        ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        : <Printer className="mr-2 h-4 w-4" />}
                    {printing ? 'Imprimiendo...' : 'Imprimir'}
                </Button>
            </div>
            {issue && <p className="text-xs text-amber-600">{issue}</p>}
        </div>
    )
}
