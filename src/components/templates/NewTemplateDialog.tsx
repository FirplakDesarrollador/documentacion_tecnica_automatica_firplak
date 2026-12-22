"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PlusCircle, Loader2 } from "lucide-react"
import { createTemplate, getAvailableGenericDatasetsAction } from "@/app/templates/actions"
import { toast } from "sonner"
import { getClientsAction } from "@/app/configuration/clients/actions"
import {
    CATALOG_SCOPE_OPTIONS,
    isCoreCatalogDataSource,
    normalizeCatalogScope,
    type CatalogScope,
} from "@/lib/templates/catalogScope"

interface ClientRow {
    id: string
    name: string
}

interface DatasetOption {
    id: string
    name: string
}

export function NewTemplateDialog() {
    const [open, setOpen] = useState(false)
    const [loading, setLoading] = useState(false)
    const [clients, setClients] = useState<ClientRow[]>([])
    const [datasets, setDatasets] = useState<DatasetOption[]>([])
    const [datasetsLoading, setDatasetsLoading] = useState(false)
    const [datasetsError, setDatasetsError] = useState<string | null>(null)
    const [dataSource, setDataSource] = useState<string>('core_firplak')
    const [primaryDatasetId, setPrimaryDatasetId] = useState('')
    const [brandScope, setBrandScope] = useState<'firplak' | 'private_label'>('firplak')
    const [privateLabelClientName, setPrivateLabelClientName] = useState<string>('')
    const [catalogScope, setCatalogScope] = useState<CatalogScope>('sku')
    const router = useRouter()
    const isCoreCatalog = isCoreCatalogDataSource(dataSource)

    const loadDatasets = () => {
        setDatasetsLoading(true)
        setDatasetsError(null)
        void getAvailableGenericDatasetsAction()
            .then((res) => {
                setDatasets(res.datasets)
                setDatasetsError(res.error)
            })
            .catch(() => {
                setDatasets([])
                setDatasetsError('No fue posible cargar las bases de datos. Intenta de nuevo.')
            })
            .finally(() => setDatasetsLoading(false))
    }

    const handleOpenChange = (nextOpen: boolean) => {
        setOpen(nextOpen)
        if (nextOpen) loadDatasets()
    }

    useEffect(() => {
        if (!open || !isCoreCatalog) return
        getClientsAction()
            .then((res: ClientRow[]) => setClients(Array.isArray(res) ? res : []))
            .catch(() => setClients([]))
    }, [open, isCoreCatalog])

    async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault()
        setLoading(true)

        const formData = new FormData(e.currentTarget)
        const name = formData.get("name") as string
        const width = parseFloat(formData.get("width") as string)
        const height = parseFloat(formData.get("height") as string)
        const scope = (formData.get("brand_scope") as string) || 'firplak'
        const plc = (formData.get("private_label_client_name") as string) || ''
        const selectedCatalogScope = isCoreCatalog
            ? normalizeCatalogScope(formData.get("catalog_scope"))
            : null

        if (!name || isNaN(width) || isNaN(height) || !dataSource || (!isCoreCatalog && !primaryDatasetId)) {
            toast.error("Por favor completa todos los campos correctamente.")
            setLoading(false)
            return
        }

        const res = await createTemplate({
            name,
            width_mm: width,
            height_mm: height,
            data_source: dataSource,
            brand_scope: scope === 'private_label' ? 'private_label' : 'firplak',
            private_label_client_name: scope === 'private_label' ? plc : null,
            catalog_scope: selectedCatalogScope,
            primaryDatasetId: isCoreCatalog ? null : primaryDatasetId,
        })
        setLoading(false)

        if (res.success) {
            if (typeof res.id !== 'string' || !res.id) {
                toast.error('La plantilla fue creada, pero no se recibió su identificador. Vuelve a abrirla desde Plantillas.')
                setOpen(false)
                router.refresh()
                return
            }
            toast.success("Plantilla creada exitosamente")
            setOpen(false)
            router.push(`/templates/builder?id=${res.id}`)
        } else {
            toast.error("Error al crear plantilla: " + res.error)
        }
    }

    return (
            <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogTrigger render={
                <Button>
                    <PlusCircle className="mr-2 h-4 w-4" />
                    Nueva Plantilla
                </Button>
            } />
            <DialogContent className="sm:max-w-[425px]">
                <form onSubmit={onSubmit}>
                    <DialogHeader>
                        <DialogTitle>Crear Nueva Plantilla</DialogTitle>
                        <DialogDescription>
                            Define las dimensiones del lienzo. Las medidas deben estar en milímetros (mm).
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                        <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-4 sm:gap-4">
                            <Label htmlFor="name" className="sm:text-right">
                                Nombre
                            </Label>
                            <Input id="name" name="name" placeholder="Ej. Etiqueta Estándar" className="sm:col-span-3" required />
                        </div>
                        <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-4 sm:gap-4">
                            <Label htmlFor="data_source" className="sm:text-right leading-tight">
                                Fuente de Datos
                            </Label>
                            <select
                                id="data_source" name="data_source" required
                                value={dataSource}
                                onChange={(e) => {
                                    const next = e.target.value
                                    setDataSource(next)
                                    setCatalogScope('sku')
                                    if (!isCoreCatalogDataSource(next)) {
                                        setBrandScope('firplak')
                                        setPrivateLabelClientName('')
                                    }
                                    if (isCoreCatalogDataSource(next)) setPrimaryDatasetId('')
                                }}
                                className="sm:col-span-3 flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm ring-offset-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                            >
                                <option value="core_firplak">Catálogo Core: Productos Firplak</option>
                                <option value="custom_datasets">Bases de Datos (Genérico)</option>
                            </select>
                        </div>
                        {!isCoreCatalog && (
                            <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-4 sm:gap-4">
                                <Label htmlFor="primary_dataset_id" className="sm:text-right leading-tight">
                                    Base principal
                                </Label>
                                <div className="sm:col-span-3 space-y-2">
                                    <select
                                        id="primary_dataset_id"
                                        name="primary_dataset_id"
                                        value={primaryDatasetId}
                                        onChange={(e) => setPrimaryDatasetId(e.target.value)}
                                        disabled={datasetsLoading || datasets.length === 0}
                                        required
                                        className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm ring-offset-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-60"
                                    >
                                        <option value="" disabled>
                                            {datasetsLoading
                                                ? 'Cargando bases de datos...'
                                                : datasets.length === 0
                                                    ? 'No hay bases de datos disponibles'
                                                    : '-- Selecciona una base de datos --'}
                                        </option>
                                        {datasets.map((dataset) => (
                                            <option key={dataset.id} value={dataset.id}>{dataset.name}</option>
                                        ))}
                                    </select>
                                    {datasetsError ? (
                                        <p className="text-xs text-destructive">{datasetsError}</p>
                                    ) : datasets.length === 0 && !datasetsLoading && (
                                        <p className="text-xs text-slate-500">
                                            Primero importa una fuente en <Link href="/datasets" className="font-semibold text-indigo-600 hover:underline">Bases de Datos</Link>.
                                        </p>
                                    )}
                                    {datasets.length > 0 && (
                                        <p className="text-xs text-slate-500">
                                            Sus variables serán las disponibles para diseñar esta plantilla.
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}
                        {isCoreCatalog && (
                            <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-4 sm:gap-4">
                                <Label htmlFor="catalog_scope" className="sm:text-right leading-tight">
                                    Alcance del catálogo
                                </Label>
                                <select
                                    id="catalog_scope"
                                    name="catalog_scope"
                                    value={catalogScope}
                                    onChange={(e) => setCatalogScope(normalizeCatalogScope(e.target.value))}
                                    className="sm:col-span-3 flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm ring-offset-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                                >
                                    {CATALOG_SCOPE_OPTIONS.map((option) => (
                                        <option key={option.value} value={option.value}>
                                            {option.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                        {isCoreCatalog && (
                            <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-4 sm:gap-4">
                                <Label htmlFor="brand_scope" className="sm:text-right leading-tight">
                                    Alcance de Marca
                                </Label>
                                <select
                                    id="brand_scope"
                                    name="brand_scope"
                                    value={brandScope}
                                    onChange={(e) => {
                                        const next = (e.target.value as 'firplak' | 'private_label') || 'firplak'
                                        setBrandScope(next)
                                        if (next === 'firplak') setPrivateLabelClientName('')
                                    }}
                                    className="sm:col-span-3 flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm ring-offset-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                                >
                                    <option value="firplak">Firplak</option>
                                    <option value="private_label">Marca Propia (Cliente)</option>
                                </select>
                            </div>
                        )}
                        {isCoreCatalog && brandScope === 'private_label' && (
                            <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-4 sm:gap-4">
                                <Label htmlFor="private_label_client_name" className="sm:text-right leading-tight">
                                    Cliente
                                </Label>
                                <select
                                    id="private_label_client_name"
                                    name="private_label_client_name"
                                    value={privateLabelClientName}
                                    onChange={(e) => setPrivateLabelClientName(e.target.value)}
                                    className="sm:col-span-3 flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm ring-offset-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                                    required
                                >
                                    <option value="" disabled>-- Selecciona un cliente --</option>
                                    {clients.map((c: ClientRow) => (
                                        <option key={c.id || c.name} value={c.name}>{c.name}</option>
                                    ))}
                                </select>
                            </div>
                        )}
                        <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-4 sm:gap-4">
                            <Label htmlFor="width" className="sm:text-right">
                                Ancho (mm)
                            </Label>
                            <Input id="width" name="width" type="number" step="0.1" placeholder="Ej. 100" className="sm:col-span-3" required />
                        </div>
                        <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-4 sm:gap-4">
                            <Label htmlFor="height" className="sm:text-right">
                                Alto (mm)
                            </Label>
                            <Input id="height" name="height" type="number" step="0.1" placeholder="Ej. 150" className="sm:col-span-3" required />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={loading}>
                            Cancelar
                        </Button>
                        <Button type="submit" disabled={loading || (!isCoreCatalog && (datasetsLoading || !primaryDatasetId))}>
                            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            Crear e Iniciar
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
