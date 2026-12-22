'use client'

import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import Link from 'next/link'
import {
    Printer,
    Search,
    X,
    Loader2,
    CheckCircle2,
    XCircle,
    Clock,
    Settings2,
    ChevronDown,
    ChevronUp,
    FileText,
    Download,
    Plus,
    LayoutTemplate,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'

import type { GenerateProduct } from '@/components/generate/GenerateProductTable'
import { getTemplateRequiredFields, getTemplateValidationIssues } from '@/components/generate/ValidationWarnings'
import { PrintRecordTable, type PrintRecordRowState } from '@/components/print/PrintRecordTable'
import { PrintPreviewActions, PrintPreviewDialog, usePrintPreview } from '@/components/print/PrintPreviewDialog'
import { hydrateTemplateElements } from '@/lib/export/exportUtils'
import { evaluateProductRules } from '@/lib/engine/ruleEvaluator'
import type { ProductPayload } from '@/lib/engine/translator'
import { PIXELS_PER_MM } from '@/lib/constants'
import {
    PRINT_TARGET_3NSTAR,
    formatPrintSizeCm,
    normalizePrintTarget,
    resolveThermalPrintLayout,
} from '@/lib/printLayout'
import { searchPrintRecordsAction, resolvePrintAssetsAction, resolveZoneHomeEnForPrintAction } from '@/app/print/actions'
import { resolvePublicDocumentUrlsForProductAction } from '@/app/templates/actions'
import { defaultPrintSettings, normalizePrintColorMode, PRINT_SETTINGS_KEY } from '@/lib/printSettings'
import { convertImageBlobToTspl } from '@/lib/print/browserTspl'
import { printSheetsInBrowser, type BrowserPrintSheet } from '@/lib/print/browserPrint'
import {
    getWebUsbErrorMessage,
    isWebUsbSupported,
    reconnectAuthorizedWebUsbPrinter,
    requestWebUsbPrinter,
    sendWebUsbPrintJob,
    type WebUsbPrinterConnection,
} from '@/lib/print/webusb'
import {
    buildPrintRuntimeValues,
    getTemplateRenderRuntimeValues,
    isValidOfNumber,
    normalizeOfNumberInput,
    PRINT_RUNTIME_VARIABLE_KEYS,
    templateUsesPrintRuntimeVariable,
} from '@/lib/templates/printRuntimeVariables'
import { appendLabelBoxSuffix, expandLabelBoxProducts } from '@/lib/engine/labelParts'
import { attachDocumentQrUrls, collectRelatedDocumentQrSlots } from '@/lib/templates/documentQrFields'
import { getTemplateCatalogScope, type CatalogTarget } from '@/lib/templates/catalogScope'
import {
    getCatalogTargetIdForScope,
    getPrintDocumentTypeLabel,
    intersectPrintCandidates,
    PRINT_DOCUMENT_TYPE_OPTIONS,
    resolveEffectivePrintTemplateId,
    type PrintDocumentType,
    type PrintTemplateOption,
} from '@/lib/templates/printDocumentSelection'

interface PrintClientProps {
    templates: PrintTemplateOption[]
    rules: Record<string, unknown>[]
    canEditAgentUrl?: boolean
    canUseWebUsb?: boolean
    canSeeDraftTemplates?: boolean
}

type PrintSearchMeta = {
    coreTotal: number
    coreLimit: number
    datasetLimitReached: boolean
}

const MIN_PRINT_SEARCH_LENGTH = 2

type PrintStatus = 'pending' | 'printing' | 'done' | 'error'

interface PrintJob {
    id: string
    product: GenerateProduct
    copies: number
    ofNumber?: string | null
}

interface PrintItem extends PrintJob {
    status: PrintStatus
    error?: string
}

interface OfPrintEntry {
    id: string
    ofNumber: string
    copies: number
}

interface RenderedLabelSheet {
    blob: Blob
    outputName: string
    boxIndex: number | null
    boxTotal: number | null
}

interface PreviewJob {
    record: GenerateProduct
    template: PrintTemplateOption
    usesOfNumber: boolean
    ofNumber: string
    copies: number
}

interface RenderedPreview {
    recordId: string
    templateId: string
    ofNumber: string | null
    renderedAt: number
    sheets: RenderedLabelSheet[]
}

const PRINTER_CONFIG_KEY = 'samiGen-printer-config'
const PRINT_AGENT_VERSION = '1.0.7'
const PRINT_AGENT_DOWNLOAD_URL = `/downloads/samigen-print-agent-setup-${PRINT_AGENT_VERSION}.exe`
const PRINT_AGENT_PORTABLE_URL = `/downloads/samigen-print-agent-portable-${PRINT_AGENT_VERSION}.zip`
const PRINT_RENDER_TIMEOUT_MS = 45000
const PRINT_AGENT_TIMEOUT_MS = 60000
const PRINT_AGENT_HEALTH_TIMEOUT_MS = 12000
const PRINT_AGENT_CHECK_INTERVAL_MS = 15000
const PRINT_AGENT_OFFLINE_FAILURES = 3
const MIN_PRINT_COPIES = 1
const MAX_PRINT_COPIES = 999
const PREVIEW_OF_NUMBER = '1234'
// Las etiquetas con fecha de impresión no se reutilizan si la vista previa quedó abierta mucho tiempo.
const PREVIEW_DATETIME_MAX_AGE_MS = 5 * 60 * 1000
const CORE_FIRPLAK_SOURCE = 'core_firplak'
const GENERIC_DATASETS_SOURCE = 'custom_datasets'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type PrintTransport = 'local_agent' | 'webusb'
type DocumentQrTemplateElement = {
    type?: string
    documentQrMode?: string | null
    documentSlot?: string | null
}

interface PrinterConfig {
    transport: PrintTransport
    agentUrl: string
    printerName: string
}

interface AgentQueue {
    name: string
    portName: string
}

interface AgentHealth {
    version: string | null
    printers: string[]
    printerDetected: boolean
    supportsJobMetadata: boolean
    multipleQueues: boolean
    queues: AgentQueue[]
}

type PrintRuntimeOverrides = {
    ofNumber?: string | null
    copies?: number
}

const defaultPrinterConfig: PrinterConfig = {
    transport: 'local_agent',
    agentUrl: 'http://127.0.0.1:3344',
    printerName: '3nStar LTT334',
}

function getSavedPrintColorMode() {
    if (typeof window === 'undefined') return defaultPrintSettings.colorMode
    const saved = window.localStorage.getItem(PRINT_SETTINGS_KEY)
    if (!saved) return defaultPrintSettings.colorMode

    try {
        return normalizePrintColorMode(JSON.parse(saved)?.colorMode)
    } catch {
        return defaultPrintSettings.colorMode
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null
}

function normalizeAgentHealth(value: unknown): AgentHealth {
    if (!isRecord(value)) {
        return {
            version: null,
            printers: [],
            printerDetected: false,
            supportsJobMetadata: false,
            multipleQueues: false,
            queues: [],
        }
    }

    const capabilities = isRecord(value.capabilities) ? value.capabilities : {}
    const printers = Array.isArray(value.printers)
        ? value.printers.filter((printer): printer is string => typeof printer === 'string')
        : []
    const queues = Array.isArray(value.printerQueues)
        ? value.printerQueues
            .filter(isRecord)
            .map((queue) => ({
                name: typeof queue.name === 'string' ? queue.name : '',
                portName: typeof queue.portName === 'string' ? queue.portName : '',
            }))
            .filter((queue) => queue.name || queue.portName)
        : []

    return {
        version: typeof value.version === 'string' ? value.version : null,
        printers,
        printerDetected: value.printerDetected === true,
        supportsJobMetadata: capabilities.jobMetadata === true,
        multipleQueues: value.multipleQueues === true || queues.length > 1,
        queues,
    }
}

function normalizeAgentBaseUrl(value: string): string {
    const trimmed = value.trim()
    const fallback = defaultPrinterConfig.agentUrl
    if (!trimmed) return fallback

    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
    try {
        const url = new URL(withProtocol)
        url.pathname = url.pathname.replace(/\/(?:health|ping|scan-usb|print)\/?$/i, '')
        url.search = ''
        url.hash = ''
        return url.toString().replace(/\/$/, '')
    } catch {
        return trimmed
            .replace(/\/(?:health|ping|scan-usb|print)\/?$/i, '')
            .replace(/\/+$/, '') || fallback
    }
}

function normalizePrintTransport(value: unknown): PrintTransport {
    return value === 'webusb' ? 'webusb' : 'local_agent'
}

function isExternalTemplateDataSource(value: string | null | undefined): boolean {
    const dataSource = String(value || CORE_FIRPLAK_SOURCE).trim()
    return dataSource === GENERIC_DATASETS_SOURCE || UUID_RE.test(dataSource)
}

function getCatalogTargetForPrint(
    template: PrintTemplateOption | null,
    product: GenerateProduct,
): CatalogTarget | null {
    const scope = getTemplateCatalogScope(template?.data_source, template?.catalog_scope)
    if (!scope) return null

    const targetId = getCatalogTargetIdForScope(scope, product)
    return targetId ? { scope, id: targetId } : null
}

function getRecordTemplateCandidates(record: GenerateProduct): string[] {
    return Array.isArray(record.print_candidates)
        ? record.print_candidates.filter((id): id is string => typeof id === 'string')
        : []
}

function getDefaultDocumentType(templates: PrintTemplateOption[]): PrintDocumentType {
    return PRINT_DOCUMENT_TYPE_OPTIONS.find(option => templates.some(t => t.document_type === option.value))?.value ?? 'label'
}

function normalizePrinterConfig(value: unknown): PrinterConfig {
    if (!isRecord(value)) return defaultPrinterConfig

    return {
        transport: normalizePrintTransport(value.transport),
        agentUrl: typeof value.agentUrl === 'string'
            ? normalizeAgentBaseUrl(value.agentUrl)
            : defaultPrinterConfig.agentUrl,
        printerName: typeof value.printerName === 'string' && value.printerName.trim()
            ? value.printerName
            : defaultPrinterConfig.printerName,
    }
}

function normalizePrintCopyCount(value: number): number {
    if (!Number.isFinite(value)) return MIN_PRINT_COPIES
    return Math.max(MIN_PRINT_COPIES, Math.min(MAX_PRINT_COPIES, Math.trunc(value)))
}

function parsePrintCopyCount(value: string): number {
    return normalizePrintCopyCount(Number.parseInt(value, 10))
}

function hasDuplicateOfNumbers(entries: OfPrintEntry[]): boolean {
    const seen = new Set<string>()

    for (const entry of entries) {
        if (!isValidOfNumber(entry.ofNumber)) continue
        if (seen.has(entry.ofNumber)) return true
        seen.add(entry.ofNumber)
    }

    return false
}

function isDuplicateOfNumber(entries: OfPrintEntry[], ofNumber: string): boolean {
    if (!isValidOfNumber(ofNumber)) return false
    return entries.filter(entry => entry.ofNumber === ofNumber).length > 1
}

function getTimeoutSignal(timeoutMs: number) {
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
        return AbortSignal.timeout(timeoutMs)
    }

    const controller = new AbortController()
    window.setTimeout(() => controller.abort(), timeoutMs)
    return controller.signal
}

async function attachResolvedDocumentQrUrls(
    product: GenerateProduct,
    elements: DocumentQrTemplateElement[]
): Promise<GenerateProduct> {
    const slots = collectRelatedDocumentQrSlots(elements)
    if (slots.length === 0) return product

    try {
        const urls = await resolvePublicDocumentUrlsForProductAction(product as unknown as Record<string, unknown>, slots)
        return attachDocumentQrUrls(product as unknown as Record<string, unknown>, urls) as unknown as GenerateProduct
    } catch {
        return product
    }
}

function isThermalTemplate(template: PrintTemplateOption): boolean {
    return normalizePrintTarget(template.print_target) === PRINT_TARGET_3NSTAR
}

function getTemplateThermalLayout(template: PrintTemplateOption) {
    return resolveThermalPrintLayout({
        designWidthMm: template.width_mm,
        designHeightMm: template.height_mm,
        mediaWidthMm: template.media_width_mm,
        mediaLengthMm: template.media_length_mm,
        mediaGapMm: template.media_gap_mm,
    })
}

function printBrowserSheets(template: PrintTemplateOption, sheets: BrowserPrintSheet[]) {
    return printSheetsInBrowser(sheets, {
        widthMm: Number(template.width_mm) || 200,
        heightMm: Number(template.height_mm) || 100,
    })
}

function getPrintRequestError(err: unknown, fallback: string) {
    if (err instanceof DOMException && err.name === 'TimeoutError') return fallback
    if (err instanceof DOMException && err.name === 'AbortError') return fallback
    return (err as Error)?.message || fallback
}

function getAgentCheckErrorMessage(err: unknown) {
    if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        return 'La comprobacion del agente tardo mas de lo esperado. Se conserva el ultimo estado valido.'
    }

    return (err as Error)?.message || 'No se pudo comprobar el agente local.'
}

type PrintActivityInput = {
    status: 'accepted' | 'failed'
    transport: 'local_agent' | 'webusb'
    copies: number
    templateId: string
    productId: string | null
    ofNumber: string | null | undefined
    errorMessage?: string | null
}

async function recordPrintActivity(input: PrintActivityInput) {
    try {
        await fetch('/api/print/activity', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                idempotencyKey: crypto.randomUUID(),
                ...input,
            }),
            keepalive: true,
        })
    } catch {
        // La telemetria nunca debe bloquear una impresion ya aceptada.
    }
}

export function PrintClient({
    templates,
    rules,
    canEditAgentUrl = false,
    canUseWebUsb = false,
    canSeeDraftTemplates = false,
}: PrintClientProps) {
    const [textFilter, setTextFilter] = useState('')
    const [products, setProducts] = useState<GenerateProduct[]>([])
    const [searchMeta, setSearchMeta] = useState<PrintSearchMeta | null>(null)
    const [loading, setLoading] = useState(false)
    const [selectedIds, setSelectedIds] = useState<string[]>([])
    const [documentType, setDocumentType] = useState<PrintDocumentType>(() => getDefaultDocumentType(templates))
    const [templateOverrideId, setTemplateOverrideId] = useState<string | null>(null)
    const [copies, setCopies] = useState(1)
    const [showPrinterConfig, setShowPrinterConfig] = useState(false)
    const skipInitialConfigPersistenceRef = useRef(!canEditAgentUrl)
    const [printerConfig, setPrinterConfig] = useState<PrinterConfig>(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem(PRINTER_CONFIG_KEY)
            if (saved) {
                try {
                    const normalized = normalizePrinterConfig(JSON.parse(saved))
                    return {
                        ...normalized,
                        agentUrl: canEditAgentUrl ? normalized.agentUrl : defaultPrinterConfig.agentUrl,
                        transport: canUseWebUsb ? normalized.transport : 'local_agent',
                    }
                } catch { /* ignore */ }
            }
        }
        return defaultPrinterConfig
    })

    const [printItems, setPrintItems] = useState<PrintItem[]>([])
    const [isPrinting, setIsPrinting] = useState(false)
    const [showPrintDialog, setShowPrintDialog] = useState(false)
    const [showOfEntryDialog, setShowOfEntryDialog] = useState(false)
    const [ofEntries, setOfEntries] = useState<Record<string, OfPrintEntry[]>>({})
    const [agentOnline, setAgentOnline] = useState<boolean | null>(null)
    const [agentVersion, setAgentVersion] = useState<string | null>(null)
    const [agentPrinters, setAgentPrinters] = useState<string[]>([])
    const [agentQueues, setAgentQueues] = useState<AgentQueue[]>([])
    const [agentMultipleQueues, setAgentMultipleQueues] = useState(false)
    const [printerDetected, setPrinterDetected] = useState<boolean>(false)
    const [agentSupportsJobMetadata, setAgentSupportsJobMetadata] = useState<boolean>(false)
    const [agentCheckIssue, setAgentCheckIssue] = useState<string | null>(null)
    const [webUsbSupported, setWebUsbSupported] = useState(false)
    const [webUsbConnection, setWebUsbConnection] = useState<WebUsbPrinterConnection | null>(null)
    const [webUsbConnecting, setWebUsbConnecting] = useState(false)
    const [webUsbIssue, setWebUsbIssue] = useState<string | null>(null)
    const agentFailureCountRef = useRef(0)
    const agentHasRespondedRef = useRef(false)
    const agentCheckedUrlRef = useRef<string | null>(null)
    const ofEntryIdRef = useRef(0)

    const normalizedAgentUrl = useMemo(
        () => normalizeAgentBaseUrl(printerConfig.agentUrl),
        [printerConfig.agentUrl]
    )

    useEffect(() => {
        if (skipInitialConfigPersistenceRef.current) {
            skipInitialConfigPersistenceRef.current = false
            return
        }
        localStorage.setItem(PRINTER_CONFIG_KEY, JSON.stringify(printerConfig))
    }, [printerConfig])

    const checkAgent = useCallback(async () => {
        if (agentCheckedUrlRef.current !== normalizedAgentUrl) {
            agentCheckedUrlRef.current = normalizedAgentUrl
            agentFailureCountRef.current = 0
            agentHasRespondedRef.current = false
            setAgentOnline(null)
            setAgentVersion(null)
            setAgentPrinters([])
            setAgentQueues([])
            setAgentMultipleQueues(false)
            setPrinterDetected(false)
            setAgentSupportsJobMetadata(false)
            setAgentCheckIssue(null)
        }

        try {
            const res = await fetch(`${normalizedAgentUrl}/health`, {
                cache: 'no-store',
                signal: getTimeoutSignal(PRINT_AGENT_HEALTH_TIMEOUT_MS),
            })
            if (res.ok) {
                const data = normalizeAgentHealth(await res.json())
                if (agentCheckedUrlRef.current !== normalizedAgentUrl) return

                agentFailureCountRef.current = 0
                agentHasRespondedRef.current = true
                setAgentOnline(true)
                setAgentVersion(data.version)
                setAgentPrinters(data.printers)
                setAgentQueues(data.queues)
                setAgentMultipleQueues(data.multipleQueues)
                setPrinterDetected(data.printerDetected)
                setAgentSupportsJobMetadata(data.supportsJobMetadata)
                setAgentCheckIssue(null)
            } else {
                throw new Error(`El agente respondio con estado HTTP ${res.status}.`)
            }
        } catch (err) {
            if (agentCheckedUrlRef.current !== normalizedAgentUrl) return

            agentFailureCountRef.current += 1
            setAgentCheckIssue(getAgentCheckErrorMessage(err))

            if (!agentHasRespondedRef.current || agentFailureCountRef.current >= PRINT_AGENT_OFFLINE_FAILURES) {
                setAgentOnline(false)
                setAgentVersion(null)
                setAgentPrinters([])
                setAgentQueues([])
                setAgentMultipleQueues(false)
                setPrinterDetected(false)
                setAgentSupportsJobMetadata(false)
            }
        }
    }, [normalizedAgentUrl])

    useEffect(() => {
        if (printerConfig.transport !== 'local_agent') return

        checkAgent()
        const interval = setInterval(checkAgent, PRINT_AGENT_CHECK_INTERVAL_MS)
        return () => clearInterval(interval)
    }, [checkAgent, printerConfig.transport])

    useEffect(() => {
        const supported = canUseWebUsb && isWebUsbSupported()
        setWebUsbSupported(supported)
        if (!supported || printerConfig.transport !== 'webusb') return

        let cancelled = false
        reconnectAuthorizedWebUsbPrinter()
            .then((connection) => {
                if (cancelled) return
                if (connection) {
                    setWebUsbConnection(connection)
                    setWebUsbIssue(null)
                }
            })
            .catch((err: unknown) => {
                if (!cancelled) setWebUsbIssue(getWebUsbErrorMessage(err))
            })

        return () => {
            cancelled = true
        }
    }, [canUseWebUsb, printerConfig.transport])

    const connectWebUsbPrinter = useCallback(async () => {
        setWebUsbConnecting(true)
        setWebUsbIssue(null)

        try {
            const connection = await requestWebUsbPrinter()
            setWebUsbConnection(connection)
            toast.success(`Impresora WebUSB conectada: ${connection.deviceName}`)
        } catch (err: unknown) {
            const message = getWebUsbErrorMessage(err)
            setWebUsbIssue(message)
            setWebUsbConnection(null)
            toast.error(message)
        } finally {
            setWebUsbConnecting(false)
        }
    }, [])

    const availableDocumentTypes = useMemo(
        () => PRINT_DOCUMENT_TYPE_OPTIONS.filter(option => templates.some(t => t.document_type === option.value)),
        [templates]
    )
    const documentTypeLabel = getPrintDocumentTypeLabel(documentType).toLowerCase()
    const templatesById = useMemo(
        () => new Map(templates.map(template => [template.id, template])),
        [templates]
    )
    const requiredFieldsByTemplate = useMemo(
        () => new Map(templates.map(template => [template.id, getTemplateRequiredFields(template.elements_json)])),
        [templates]
    )

    // La plantilla no se elige antes de buscar: sale de los registros seleccionados.
    const selectedRecords = useMemo(
        () => products.filter(p => selectedIds.includes(p.id)),
        [products, selectedIds]
    )
    const compatibleTemplateIds = useMemo(
        () => intersectPrintCandidates(selectedRecords.map(getRecordTemplateCandidates)),
        [selectedRecords]
    )
    const selectedTemplateId = resolveEffectivePrintTemplateId(compatibleTemplateIds, templateOverrideId)
    const selectedTemplate = selectedTemplateId ? templatesById.get(selectedTemplateId) ?? null : null
    const selectedTemplateUsesExternalRows = isExternalTemplateDataSource(selectedTemplate?.data_source)
    const recordLabel = selectedTemplateUsesExternalRows ? 'registro' : 'producto'
    const recordLabelPlural = selectedTemplateUsesExternalRows ? 'registros' : 'productos'

    const templateRequiresOfNumber = useMemo(
        () => selectedTemplate
            ? templateUsesPrintRuntimeVariable(selectedTemplate.elements_json, PRINT_RUNTIME_VARIABLE_KEYS.ofNumber)
            : false,
        [selectedTemplate]
    )

    const selectedPrintTransport = printerConfig.transport
    const requiresAgent = selectedTemplate !== null && isThermalTemplate(selectedTemplate)
    const usesWebUsb = requiresAgent && selectedPrintTransport === 'webusb'
    const thermalLayout = useMemo(
        () => selectedTemplate && requiresAgent ? getTemplateThermalLayout(selectedTemplate) : null,
        [requiresAgent, selectedTemplate]
    )

    const requiredFields = useMemo(
        () => selectedTemplate ? getTemplateRequiredFields(selectedTemplate.elements_json) : [],
        [selectedTemplate]
    )

    const recordRowStates = useMemo(() => {
        const states = new Map<string, PrintRecordRowState>()

        for (const record of products) {
            const candidates = getRecordTemplateCandidates(record)
            const fitsCurrentTemplate = Boolean(selectedTemplateId && candidates.includes(selectedTemplateId))
            const rowTemplateId = fitsCurrentTemplate ? selectedTemplateId : candidates[0] ?? null
            const rowTemplate = rowTemplateId ? templatesById.get(rowTemplateId) ?? null : null
            const issues = rowTemplateId
                ? getTemplateValidationIssues(record, requiredFieldsByTemplate.get(rowTemplateId) ?? [])
                : []

            let recordIssue: string | null = null
            if (record.is_exportable === false) {
                recordIssue = (record.inactive_reasons ?? []).join(', ') || 'Registro inactivo'
            } else if (!rowTemplate) {
                recordIssue = `Sin plantilla de ${documentTypeLabel} para este registro`
            } else if (issues.length > 0) {
                recordIssue = `Datos incompletos: ${issues.map(issue => issue.field).join(', ')}`
            }

            const needsOtherTemplate = rowTemplate && record.is_exportable !== false && selectedTemplateId && !fitsCurrentTemplate
            const disabledReason = needsOtherTemplate
                ? `Usa otra plantilla (${rowTemplate.name}). Imprímelo en otra tanda.`
                : recordIssue

            states.set(record.id, {
                templateId: rowTemplate?.id ?? null,
                sizeLabel: rowTemplate ? formatPrintSizeCm(rowTemplate) : null,
                disabledReason,
                recordIssue,
            })
        }

        return states
    }, [documentTypeLabel, products, requiredFieldsByTemplate, selectedTemplateId, templatesById])

    const selectedProducts = selectedRecords

    const toggleRecordSelection = useCallback((id: string) => {
        setSelectedIds(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id])
    }, [])

    // "Seleccionar todos" solo toma registros que comparten la plantilla vigente o la del primer disponible.
    const toggleAllCompatibleRecords = useCallback(() => {
        const selectable = products.filter(record => !recordRowStates.get(record.id)?.disabledReason)
        const anchorTemplateId = selectedTemplateId ?? (selectable[0] ? getRecordTemplateCandidates(selectable[0])[0] : null)
        const compatibleIds = selectable
            .filter(record => anchorTemplateId && getRecordTemplateCandidates(record).includes(anchorTemplateId))
            .map(record => record.id)
        const allSelected = compatibleIds.length > 0 && compatibleIds.every(id => selectedIds.includes(id))

        setSelectedIds(allSelected ? [] : Array.from(new Set([...selectedIds, ...compatibleIds])))
    }, [products, recordRowStates, selectedIds, selectedTemplateId])

    const createOfEntry = useCallback((productId: string): OfPrintEntry => {
        ofEntryIdRef.current += 1
        return {
            id: `${productId}:${ofEntryIdRef.current}`,
            ofNumber: '',
            copies: normalizePrintCopyCount(copies),
        }
    }, [copies])

    const addOfEntry = useCallback((productId: string) => {
        setOfEntries(prev => ({
            ...prev,
            [productId]: [...(prev[productId] ?? []), createOfEntry(productId)],
        }))
    }, [createOfEntry])

    const updateOfEntry = useCallback((
        productId: string,
        entryId: string,
        patch: Partial<Pick<OfPrintEntry, 'ofNumber' | 'copies'>>
    ) => {
        setOfEntries(prev => ({
            ...prev,
            [productId]: (prev[productId] ?? []).map(entry =>
                entry.id === entryId ? { ...entry, ...patch } : entry
            ),
        }))
    }, [])

    const removeOfEntry = useCallback((productId: string, entryId: string) => {
        setOfEntries(prev => {
            const entries = prev[productId] ?? []
            if (entries.length <= 1) return prev

            return {
                ...prev,
                [productId]: entries.filter(entry => entry.id !== entryId),
            }
        })
    }, [])

    const invalidOfProducts = useMemo(
        () => templateRequiresOfNumber
            ? selectedProducts.filter(product => {
                const entries = ofEntries[product.id] ?? []
                return entries.length === 0 ||
                    entries.some(entry =>
                        !isValidOfNumber(entry.ofNumber) ||
                        !Number.isInteger(entry.copies) ||
                        entry.copies < MIN_PRINT_COPIES ||
                        entry.copies > MAX_PRINT_COPIES
                    ) ||
                    hasDuplicateOfNumbers(entries)
            })
            : [],
        [ofEntries, selectedProducts, templateRequiresOfNumber]
    )

    const warnings = useMemo(() =>
        selectedProducts.map(p => ({
            productCode: p.code,
            productName: p.final_name_es || '',
            issues: getTemplateValidationIssues(p, requiredFields),
        })),
        [selectedProducts, requiredFields]
    )

    const hasWarnings = warnings.some(w => w.issues.length > 0)

    const [hasSearched, setHasSearched] = useState(false)
    const { preview, openPreview, closePreview } = usePrintPreview()
    const [previewJob, setPreviewJob] = useState<PreviewJob | null>(null)
    const renderedPreviewRef = useRef<RenderedPreview | null>(null)

    const unavailableCount = products.filter(record => recordRowStates.get(record.id)?.disabledReason).length
    const coreResultsTruncated = searchMeta !== null && searchMeta.coreTotal > searchMeta.coreLimit
    const agentNeedsUpdate = agentVersion !== null && agentVersion !== PRINT_AGENT_VERSION
    /** Un solo diagnóstico accionable que impide imprimir la plantilla en este equipo, o null si está lista. */
    const getPrintIssue = (template: PrintTemplateOption): string | null => {
        if (!isThermalTemplate(template)) return null

        const layout = getTemplateThermalLayout(template)
        if (!layout.ok) return layout.message

        if (printerConfig.transport === 'webusb') {
            if (!webUsbSupported) return 'WebUSB requiere Chrome o Edge compatible'
            return webUsbConnection ? null : 'Conecta la impresora por WebUSB'
        }

        if (agentOnline === null) return 'Verificando agente local'
        if (agentOnline === false) return 'Instala o inicia el agente local'
        if (!printerDetected) return 'Conecta la impresora USB'
        if (agentNeedsUpdate || !agentSupportsJobMetadata) {
            return `Actualiza el agente local a la version ${PRINT_AGENT_VERSION}`
        }
        return null
    }
    const selectedPrintIssue = selectedTemplate ? getPrintIssue(selectedTemplate) : null

    const resetSearchResults = useCallback(() => {
        setSelectedIds([])
        setProducts([])
        setSearchMeta(null)
        setHasSearched(false)
        setTemplateOverrideId(null)
        setShowOfEntryDialog(false)
        setOfEntries({})
    }, [])

    const runSearch = useCallback(async (nextDocumentType: PrintDocumentType) => {
        if (textFilter.trim().length < MIN_PRINT_SEARCH_LENGTH) {
            toast.error(`Escribe al menos ${MIN_PRINT_SEARCH_LENGTH} caracteres del código o la descripción.`)
            return
        }

        setLoading(true)
        setHasSearched(true)
        try {
            const result = await searchPrintRecordsAction(textFilter, nextDocumentType)
            setProducts(result.records as unknown as GenerateProduct[])
            setSearchMeta({
                coreTotal: result.coreTotal,
                coreLimit: result.coreLimit,
                datasetLimitReached: result.datasetLimitReached,
            })
            setSelectedIds([])
            setTemplateOverrideId(null)
        } catch (err: unknown) {
            toast.error('Error al buscar: ' + ((err as Error)?.message || 'Error desconocido'))
        } finally {
            setLoading(false)
        }
    }, [textFilter])

    const handleSearch = useCallback(() => runSearch(documentType), [documentType, runSearch])

    const changeDocumentType = useCallback((nextDocumentType: PrintDocumentType) => {
        if (nextDocumentType === documentType) return
        setDocumentType(nextDocumentType)
        const keepSearch = hasSearched && textFilter.trim().length >= MIN_PRINT_SEARCH_LENGTH
        resetSearchResults()
        if (keepSearch) void runSearch(nextDocumentType)
    }, [documentType, hasSearched, resetSearchResults, runSearch, textFilter])

    // Única fuente de las imágenes: la vista previa muestra exactamente lo que se imprime.
    const renderProductSheets = async (
        template: PrintTemplateOption,
        product: GenerateProduct,
        options: { ofNumber?: string | null; highResolution: boolean },
    ): Promise<RenderedLabelSheet[]> => {
        const usesExternalRows = isExternalTemplateDataSource(template.data_source) || product.is_external === true
        const catalogTarget = usesExternalRows ? null : getCatalogTargetForPrint(template, product)
        if (!usesExternalRows && !catalogTarget) {
            throw new Error('No fue posible identificar la entidad de catálogo para imprimir.')
        }

        const elements: Array<Record<string, unknown> & DocumentQrTemplateElement> = (() => {
            try { return JSON.parse(template.elements_json || '[]') }
            catch { return [] }
        })()

        const isUuid = (v: unknown): v is string =>
            typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)

        const assetIds = elements
            .filter((el) =>
                (el.type === 'image' || el.type === 'dynamic_image') &&
                typeof el.content === 'string' &&
                isUuid(el.content)
            )
            .map((el) => el.content as string)

        const assetMap = await resolvePrintAssetsAction(assetIds)
        let updatedProduct: GenerateProduct & Record<string, unknown>

        if (usesExternalRows) {
            updatedProduct = {
                ...product,
                ...buildPrintRuntimeValues({ ofNumber: options.ofNumber }),
            }
        } else if (catalogTarget?.scope === 'sku') {
            const engineResult = evaluateProductRules(product as unknown as Parameters<typeof evaluateProductRules>[0], rules as unknown as Parameters<typeof evaluateProductRules>[1])
            const finalNameEs = engineResult.finalNameEs || product.final_name_es || ''

            const { translateProductToEnglish } = await import('@/lib/engine/translator')
            const productType = (product.product_type || 'MUEBLE').toUpperCase()
            const translationResult = await translateProductToEnglish(product as unknown as ProductPayload, productType, engineResult.activeVariableIds)
            const finalNameEn = translationResult.translatedName || product.final_name_en || ''

            const zoneEn = await resolveZoneHomeEnForPrintAction(product.zone_home as string | null | undefined)
            updatedProduct = {
                ...product,
                final_name_es: finalNameEs,
                final_name_en: finalNameEn,
                zone_home_en: zoneEn || undefined,
                ...buildPrintRuntimeValues({ ofNumber: options.ofNumber }),
            }
        } else {
            const zoneEn = await resolveZoneHomeEnForPrintAction(product.zone_home as string | null | undefined)
            updatedProduct = {
                ...product,
                zone_home_en: zoneEn || undefined,
                ...buildPrintRuntimeValues({ ofNumber: options.ofNumber }),
            }
        }

        const labelBoxProducts = catalogTarget?.scope === 'sku'
            ? expandLabelBoxProducts(updatedProduct)
            : [updatedProduct]
        const widthPx = Math.round((template.width_mm || 200) * PIXELS_PER_MM)
        const heightPx = Math.round((template.height_mm || 100) * PIXELS_PER_MM)
        const sheets: RenderedLabelSheet[] = []

        for (const labelBoxProduct of labelBoxProducts) {
            const productWithDocumentQr = usesExternalRows
                ? labelBoxProduct
                : await attachResolvedDocumentQrUrls(labelBoxProduct as GenerateProduct, elements)
            const hydrated = await hydrateTemplateElements(elements, productWithDocumentQr, assetMap)
            const response = await fetch('/api/print', {
                method: 'POST',
                signal: getTimeoutSignal(PRINT_RENDER_TIMEOUT_MS),
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    templateId: template.id,
                    productId: usesExternalRows || catalogTarget?.scope === 'sku' ? product.id : null,
                    catalogTarget,
                    isExternalSource: usesExternalRows,
                    ...(!usesExternalRows ? { runtimeValues: getTemplateRenderRuntimeValues(labelBoxProduct) } : {}),
                    format: 'jpg',
                    highResolution: options.highResolution,
                    elements: hydrated,
                    width: widthPx,
                    height: heightPx,
                    templateFontFamily: template.template_font_family,
                    copies: 1,
                }),
            })
            .catch((err: unknown) => {
                throw new Error(getPrintRequestError(err, `La generacion de imagen para ${product.code} tardo demasiado.`))
            })

            if (!response.ok) {
                const payload = await response.json().catch(() => null)
                throw new Error(payload?.error || `Error al generar imagen para ${product.code}`)
            }

            const blob = await response.blob()
            if (!blob || blob.size <= 0) {
                throw new Error(`Imagen vacia para ${product.code}`)
            }

            sheets.push({
                blob,
                outputName: appendLabelBoxSuffix(product.code || 'etiqueta', labelBoxProduct),
                boxIndex: typeof labelBoxProduct._labelBoxIndex === 'number' ? labelBoxProduct._labelBoxIndex : null,
                boxTotal: typeof labelBoxProduct._labelBoxTotal === 'number' ? labelBoxProduct._labelBoxTotal : null,
            })
        }

        return sheets
    }

    // Las plantillas estándar acumulan sus hojas en browserSheets para abrir un solo diálogo al final de la cola.
    const sendProductSheets = async (
        template: PrintTemplateOption,
        product: GenerateProduct,
        sheets: RenderedLabelSheet[],
        runtimeOverrides: PrintRuntimeOverrides,
        browserSheets: BrowserPrintSheet[],
    ): Promise<void> => {
        const printCopies = normalizePrintCopyCount(runtimeOverrides.copies ?? copies)

        if (isThermalTemplate(template)) {
            const layout = getTemplateThermalLayout(template)
            if (!layout.ok) throw new Error(layout.message)

            const sendPreparedJob = async (
                job: RenderedLabelSheet,
                printCopies: number
            ) => {
                const colorMode = getSavedPrintColorMode()

                if (printerConfig.transport === 'webusb') {
                    if (!webUsbConnection) {
                        throw new Error('Conecta la impresora por WebUSB antes de imprimir.')
                    }

                    const tspl = await convertImageBlobToTspl(job.blob, {
                        copies: printCopies,
                        colorMode,
                        mediaWidthMm: layout.mediaWidthMm,
                        mediaLengthMm: layout.mediaLengthMm,
                        mediaGapMm: layout.mediaGapMm,
                        rotation: layout.rotation,
                    })
                    await sendWebUsbPrintJob(webUsbConnection, tspl.bytes)
                    void recordPrintActivity({
                        status: 'accepted',
                        transport: 'webusb',
                        copies: printCopies,
                        templateId: template.id,
                        productId: product.id,
                        ofNumber: runtimeOverrides.ofNumber,
                    })
                    return
                }

                const formData = new FormData()
                formData.append('file', new File([job.blob], `${job.outputName}.jpg`, { type: 'image/jpeg' }))
                formData.append('copies', String(printCopies))
                formData.append('colorMode', colorMode)
                formData.append('job', JSON.stringify({
                    printTarget: PRINT_TARGET_3NSTAR,
                    designWidthMm: template.width_mm,
                    designHeightMm: template.height_mm,
                    mediaWidthMm: layout.mediaWidthMm,
                    mediaLengthMm: layout.mediaLengthMm,
                    mediaGapMm: layout.mediaGapMm,
                }))

                const agentResponse = await fetch(`${normalizedAgentUrl}/print`, {
                    method: 'POST',
                    signal: getTimeoutSignal(PRINT_AGENT_TIMEOUT_MS),
                    body: formData,
                })
                .catch((err: unknown) => {
                    throw new Error(getPrintRequestError(err, 'El agente local no respondio a tiempo. Revisa si la impresora quedo ocupada, apagada o con error.'))
                })

                if (!agentResponse.ok) {
                    const payload = await agentResponse.json().catch(() => null)
                    throw new Error(payload?.error || 'Error al enviar a la impresora local')
                }

                void recordPrintActivity({
                    status: 'accepted',
                    transport: 'local_agent',
                    copies: printCopies,
                    templateId: template.id,
                    productId: product.id,
                    ofNumber: runtimeOverrides.ofNumber,
                })
            }

            for (const preparedJob of sheets) {
                await sendPreparedJob(preparedJob, printCopies)
            }

            return
        }

        if (sheets.some(sheet => sheet.boxTotal !== null)) {
            // Juegos completos: caja 1, caja 2, caja 1, caja 2...
            for (let setIndex = 0; setIndex < printCopies; setIndex += 1) {
                browserSheets.push(...sheets.map(({ blob }) => ({ blob, copies: 1 })))
            }
        } else {
            browserSheets.push(...sheets.map(({ blob }) => ({ blob, copies: printCopies })))
        }
    }

    const loadPreview = (job: PreviewJob) => {
        const { record, template, usesOfNumber } = job
        const hasRealOfNumber = usesOfNumber && isValidOfNumber(job.ofNumber)
        const ofNumber = usesOfNumber ? (hasRealOfNumber ? job.ofNumber : PREVIEW_OF_NUMBER) : null

        renderedPreviewRef.current = null
        setPreviewJob(job)
        void openPreview({
            title: record.code,
            description: record.final_name_es || '',
            note: usesOfNumber && !hasRealOfNumber
                ? `La OF ${PREVIEW_OF_NUMBER} es de ejemplo; escribe la real para imprimir.`
                : null,
        }, async () => {
            const sheets = await renderProductSheets(template, record, {
                ofNumber,
                highResolution: !isThermalTemplate(template),
            })
            renderedPreviewRef.current = {
                recordId: record.id,
                templateId: template.id,
                ofNumber: hasRealOfNumber ? ofNumber : null,
                renderedAt: Date.now(),
                sheets,
            }
            return sheets.map(sheet => ({
                blob: sheet.blob,
                caption: sheet.boxTotal !== null ? `Caja ${sheet.boxIndex} de ${sheet.boxTotal}` : null,
            }))
        })
    }

    const handlePreviewRecord = (record: GenerateProduct, templateId: string) => {
        const template = templatesById.get(templateId)
        if (!template) return

        loadPreview({
            record,
            template,
            usesOfNumber: templateUsesPrintRuntimeVariable(template.elements_json, PRINT_RUNTIME_VARIABLE_KEYS.ofNumber),
            ofNumber: '',
            copies: normalizePrintCopyCount(copies),
        })
    }

    const handlePreviewOfNumberChange = (value: string) => {
        if (!previewJob) return
        const nextJob = { ...previewJob, ofNumber: normalizeOfNumberInput(value) }
        // Con la OF completa se genera la etiqueta definitiva, que es la misma que se imprime.
        if (isValidOfNumber(nextJob.ofNumber) && nextJob.ofNumber !== previewJob.ofNumber) loadPreview(nextJob)
        else setPreviewJob(nextJob)
    }

    /** Devuelve las hojas de la vista previa solo si corresponden exactamente a lo que se va a imprimir. */
    const getReusablePreviewSheets = (job: PreviewJob): RenderedLabelSheet[] | null => {
        const rendered = renderedPreviewRef.current
        if (!rendered) return null

        const matchesJob = rendered.recordId === job.record.id &&
            rendered.templateId === job.template.id &&
            rendered.ofNumber === (job.usesOfNumber ? job.ofNumber : null)
        const showsDatetime = templateUsesPrintRuntimeVariable(job.template.elements_json, PRINT_RUNTIME_VARIABLE_KEYS.printDatetime)
        const isStale = showsDatetime && Date.now() - rendered.renderedAt > PREVIEW_DATETIME_MAX_AGE_MS

        return matchesJob && !isStale ? rendered.sheets : null
    }

    const previewPrintIssue = previewJob
        ? recordRowStates.get(previewJob.record.id)?.recordIssue ??
            getPrintIssue(previewJob.template) ??
            (previewJob.usesOfNumber && !isValidOfNumber(previewJob.ofNumber) ? 'Escribe la OF de 4 dígitos para imprimir' : null)
        : null

    const printFromPreview = async () => {
        if (!previewJob || previewPrintIssue || isPrinting) return
        const { record, template, usesOfNumber } = previewJob
        const ofNumber = usesOfNumber ? previewJob.ofNumber : null

        setIsPrinting(true)
        try {
            const sheets = getReusablePreviewSheets(previewJob) ?? await renderProductSheets(template, record, {
                ofNumber,
                highResolution: !isThermalTemplate(template),
            })
            const browserSheets: BrowserPrintSheet[] = []
            await sendProductSheets(template, record, sheets, { ofNumber, copies: previewJob.copies }, browserSheets)
            closePreview()
            if (browserSheets.length > 0) await printBrowserSheets(template, browserSheets)
            toast.success(`${record.code}: ${previewJob.copies} impresion(es) ${browserSheets.length > 0 ? 'enviada(s) al dialogo de impresion' : 'enviada(s)'}`)
        } catch (err: unknown) {
            toast.error((err as Error)?.message || 'No se pudo imprimir')
        } finally {
            setIsPrinting(false)
        }
    }

    const handlePrintProduct = async (
        product: GenerateProduct,
        runtimeOverrides: PrintRuntimeOverrides,
        browserSheets: BrowserPrintSheet[],
    ): Promise<boolean> => {
        if (!selectedTemplate) return false
        const printIssue = getPrintIssue(selectedTemplate)
        if (printIssue) throw new Error(printIssue)

        const sheets = await renderProductSheets(selectedTemplate, product, {
            ofNumber: runtimeOverrides.ofNumber,
            highResolution: !requiresAgent,
        })
        await sendProductSheets(selectedTemplate, product, sheets, runtimeOverrides, browserSheets)
        return true
    }

    const runPrintQueue = async (jobs?: PrintJob[]) => {
        const queue = jobs ?? selectedProducts.map((product): PrintJob => ({
            id: product.id,
            product,
            copies: normalizePrintCopyCount(copies),
        }))

        if (!selectedTemplate || queue.length === 0) return

        setIsPrinting(true)
        setShowPrintDialog(true)

        const items: PrintItem[] = queue.map(job => ({ ...job, status: 'pending' }))
        setPrintItems(items)

        let done = 0
        let errors = 0
        let sentCopies = 0
        const browserSheets: BrowserPrintSheet[] = []

        for (let i = 0; i < items.length; i++) {
            const item = items[i]
            setPrintItems(prev => prev.map((p, idx) => idx === i ? { ...p, status: 'printing' } : p))

            try {
                await handlePrintProduct(item.product, { ofNumber: item.ofNumber, copies: item.copies }, browserSheets)
                setPrintItems(prev => prev.map((p, idx) => idx === i ? { ...p, status: 'done' } : p))
                done++
                sentCopies += item.copies
            } catch (err: unknown) {
                setPrintItems(prev => prev.map((p, idx) => idx === i ? { ...p, status: 'error', error: (err as Error)?.message } : p))
                errors++
            }
        }

        if (!requiresAgent && browserSheets.length > 0) {
            try {
                await printBrowserSheets(selectedTemplate, browserSheets)
            } catch (err: unknown) {
                const message = (err as Error)?.message || 'No se pudo abrir el dialogo de impresion'
                setPrintItems(prev => prev.map(p => p.status === 'done' ? { ...p, status: 'error', error: message } : p))
                setIsPrinting(false)
                toast.error(message)
                return
            }
        }

        setIsPrinting(false)
        if (done === 0) {
            toast.error(`No se imprimio ningun registro: ${errors} error(es)`)
            return
        }
        const sentLabel = requiresAgent ? 'enviada(s)' : 'enviada(s) al dialogo de impresion'
        const baseMsg = `${done} registro(s), ${sentCopies} impresion(es) ${sentLabel}`
        toast.success(errors > 0 ? `${baseMsg}, ${errors} error(es)` : baseMsg)
    }

    const startPrinting = async () => {
        if (!selectedTemplate || selectedProducts.length === 0) return

        if (templateRequiresOfNumber) {
            setOfEntries(selectedProducts.reduce<Record<string, OfPrintEntry[]>>((next, product) => {
                next[product.id] = [createOfEntry(product.id)]
                return next
            }, {}))
            setShowOfEntryDialog(true)
            return
        }

        await runPrintQueue()
    }

    const startPrintingWithOfEntries = async () => {
        if (!selectedTemplate || selectedProducts.length === 0) return

        if (invalidOfProducts.length > 0) {
            toast.error('Cada registro debe tener OF de 4 digitos, sin repetir, y copias validas.')
            return
        }

        const jobs = selectedProducts.flatMap((product): PrintJob[] =>
            (ofEntries[product.id] ?? []).map(entry => ({
                id: entry.id,
                product,
                ofNumber: entry.ofNumber,
                copies: entry.copies,
            }))
        )

        setShowOfEntryDialog(false)
        setOfEntries({})
        await runPrintQueue(jobs)
    }

    const statusIcon = (status: PrintStatus) => {
        if (status === 'pending') return <Clock className="w-4 h-4 text-slate-300 shrink-0" />
        if (status === 'printing') return <Loader2 className="w-4 h-4 animate-spin text-indigo-500 shrink-0" />
        if (status === 'done') return <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0" />
        return <XCircle className="w-4 h-4 text-red-400 shrink-0" />
    }

    return (
        <div className="flex flex-col gap-6">
            {/* Tipo de documento y plantilla resuelta por los registros seleccionados */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-3">
                    <FileText className="w-5 h-5 text-indigo-500 shrink-0" />
                    <span className="text-sm font-semibold text-slate-700">Tipo de documento:</span>
                    <div className="flex flex-wrap bg-slate-100 p-0.5 rounded-lg">
                        {availableDocumentTypes.map(option => (
                            <button
                                key={option.value}
                                type="button"
                                onClick={() => changeDocumentType(option.value)}
                                className={`px-4 py-1.5 text-sm font-semibold rounded-md transition-all ${
                                    documentType === option.value ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <LayoutTemplate className="w-5 h-5 text-indigo-500 shrink-0" />
                    <span className="text-sm font-semibold text-slate-700">Plantilla:</span>
                    {selectedTemplate ? (
                        compatibleTemplateIds.length > 1 ? (
                            <select
                                value={selectedTemplate.id}
                                onChange={(e) => setTemplateOverrideId(e.target.value)}
                                className="h-9 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                            >
                                {compatibleTemplateIds.map((templateId, index) => {
                                    const template = templatesById.get(templateId)
                                    if (!template) return null
                                    return (
                                        <option key={templateId} value={templateId}>
                                            {template.name}
                                            {index === 0 ? ' (predeterminada)' : ''}
                                            {!template.production_enabled ? ' · borrador' : ''}
                                        </option>
                                    )
                                })}
                            </select>
                        ) : (
                            <span className="text-sm font-medium text-slate-800">{selectedTemplate.name}</span>
                        )
                    ) : (
                        <span className="text-sm text-slate-400">Automática: se asigna al seleccionar un registro</span>
                    )}
                    {selectedTemplate && !selectedTemplate.production_enabled && (
                        <Badge className="bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 hover:bg-amber-50 text-[10px] font-bold uppercase tracking-tight">
                            Borrador · no visible para producción
                        </Badge>
                    )}
                    {selectedTemplate && (
                        <span className="text-xs text-slate-400 sm:ml-auto">
                            {selectedTemplate.width_mm}&times;{selectedTemplate.height_mm}mm
                            {requiresAgent && thermalLayout?.ok
                                ? ` - 3nStar ${thermalLayout.mediaWidthMm}x${thermalLayout.mediaLengthMm}mm - ${thermalLayout.message}`
                                : ` - ${selectedTemplate.orientation}`}
                        </span>
                    )}
                </div>
            </div>

            {availableDocumentTypes.length === 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-700">
                    No hay plantillas habilitadas para producción.
                    {canSeeDraftTemplates && (
                        <> Actívalas desde <Link href="/templates" className="underline">Plantillas</Link>.</>
                    )}
                </div>
            )}

            {/* Single text search */}
            <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="flex items-center gap-3">
                    <div className="relative flex-1 max-w-lg">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                        <Input
                            type="text"
                            placeholder="Buscar por código, descripción, color o proyecto..."
                            value={textFilter}
                            onChange={(e) => setTextFilter(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') handleSearch() }}
                            className="pl-9 pr-8 h-10 w-full"
                        />
                        {textFilter && (
                            <button
                                onClick={() => setTextFilter('')}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        )}
                    </div>
                    <Button onClick={handleSearch} disabled={loading || availableDocumentTypes.length === 0} className="shrink-0">
                        {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Search className="w-4 h-4 mr-2" />}
                        Buscar
                    </Button>
                </div>
                <p className="text-xs text-slate-400 mt-2">
                    Busca en el catálogo (SKU, nombre, color, referencia) y en las bases de datos de proyectos con plantilla de {documentTypeLabel}.
                </p>
            </div>

            {/* Printer settings */}
            {availableDocumentTypes.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-4">
                    <div className="flex flex-wrap items-center gap-4">
                        <div className="flex items-center gap-2">
                            <span className="text-sm text-slate-500">Copias:</span>
                            <Input
                                type="number"
                                min={1}
                                max={999}
                                value={copies}
                                onChange={(e) => setCopies(parsePrintCopyCount(e.target.value))}
                                className="w-20 h-9 text-center"
                            />
                        </div>

                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setShowPrinterConfig(!showPrinterConfig)}
                            className="text-slate-500 ml-auto"
                        >
                            <Settings2 className="w-4 h-4 mr-1" />
                            Conexi&oacute;n
                            {showPrinterConfig ? <ChevronUp className="w-3 h-3 ml-1" /> : <ChevronDown className="w-3 h-3 ml-1" />}
                        </Button>
                    </div>

                    {showPrinterConfig && (
                        <div className="flex flex-col gap-3 pt-2 border-t border-slate-100">
                            <div className="grid grid-cols-1 gap-3">
                                <div className="flex flex-col gap-2">
                                    <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                                        Agente de impresi&oacute;n
                                    </label>
                                    <div className="flex flex-wrap bg-slate-100 p-0.5 rounded-lg w-fit">
                                        <button
                                            type="button"
                                            onClick={() => setPrinterConfig(prev => ({ ...prev, transport: 'local_agent' }))}
                                            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                                                selectedPrintTransport === 'local_agent' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                                            }`}
                                        >
                                            USB directo con agente local
                                        </button>
                                        {canUseWebUsb && <button
                                            type="button"
                                            onClick={() => setPrinterConfig(prev => ({ ...prev, transport: 'webusb' }))}
                                            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                                                selectedPrintTransport === 'webusb' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                                            }`}
                                        >
                                            Web USB
                                        </button>}
                                    </div>
                                </div>

                                {selectedPrintTransport === 'local_agent' && (
                                <div className="flex flex-col gap-2">
                                    <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                                        URL del agente
                                    </label>
                                    <div className="flex flex-wrap gap-2">
                                        <Input
                                            value={printerConfig.agentUrl}
                                            readOnly={!canEditAgentUrl}
                                            disabled={!canEditAgentUrl}
                                            onChange={canEditAgentUrl
                                                ? (e) => setPrinterConfig(prev => ({ ...prev, agentUrl: e.target.value }))
                                                : undefined}
                                            onBlur={canEditAgentUrl
                                                ? () => setPrinterConfig(prev => ({ ...prev, agentUrl: normalizeAgentBaseUrl(prev.agentUrl) }))
                                                : undefined}
                                            placeholder="http://127.0.0.1:3344"
                                            className="min-w-0 flex-1 basis-full font-mono text-sm sm:basis-0"
                                        />
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => {
                                                const nextConfig = { ...printerConfig, agentUrl: defaultPrinterConfig.agentUrl }
                                                setPrinterConfig(nextConfig)
                                                localStorage.setItem(PRINTER_CONFIG_KEY, JSON.stringify(nextConfig))
                                            }}
                                        >
                                            Restablecer
                                        </Button>
                                        <Button variant="outline" size="sm" onClick={checkAgent}>
                                            Probar
                                        </Button>
                                    </div>
                                    {!canEditAgentUrl && (
                                        <p className="text-xs text-slate-500">
                                            Gestionado por TI. Puedes restablecerlo al agente local predeterminado.
                                        </p>
                                    )}
                                </div>
                                )}
                            </div>

                            {selectedPrintTransport === 'local_agent' && (
                            /* Agent status */
                            <div className={`rounded-xl px-4 py-3 text-sm border ${
                                agentOnline === true && (!requiresAgent || agentSupportsJobMetadata)
                                    ? agentMultipleQueues
                                        ? 'bg-amber-50 border-amber-200 text-amber-700'
                                        : 'bg-green-50 border-green-200 text-green-700'
                                    : agentOnline === false
                                    ? 'bg-amber-50 border-amber-200 text-amber-700'
                                    : 'bg-slate-50 border-slate-200 text-slate-500'
                            }`}>
                                    {agentOnline === true ? (
                                        requiresAgent && (agentNeedsUpdate || !agentSupportsJobMetadata) ? (
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                                                    <span><strong>Actualiza el agente local</strong></span>
                                                </div>
                                                <p className="text-xs text-amber-600 mt-1">
                                                    Esta plantilla necesita metadata de tama&ntilde;o de etiqueta. Instala el agente {PRINT_AGENT_VERSION} para evitar impresiones con formato incorrecto.
                                                </p>
                                                <div className="mt-3 flex flex-wrap items-center gap-2">
                                                    <a
                                                        href={PRINT_AGENT_DOWNLOAD_URL}
                                                        download
                                                        className="inline-flex h-8 items-center justify-center rounded-md border border-amber-300 bg-white px-3 text-xs font-medium text-amber-700 shadow-xs transition-colors hover:bg-amber-100"
                                                    >
                                                        <Download className="w-3.5 h-3.5 mr-1" />
                                                        Descargar actualizaci&oacute;n
                                                    </a>
                                                    <a
                                                        href={PRINT_AGENT_PORTABLE_URL}
                                                        download
                                                        className="inline-flex h-8 items-center justify-center rounded-md border border-amber-200 bg-amber-50 px-3 text-xs font-medium text-amber-700 transition-colors hover:bg-amber-100"
                                                    >
                                                        ZIP portable
                                                    </a>
                                                    <Button variant="ghost" size="sm" onClick={checkAgent} className="h-8 text-amber-700 hover:bg-amber-100">
                                                        Probar de nuevo
                                                    </Button>
                                                </div>
                                            </div>
                                        ) : printerDetected ? (
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    <span className={`w-2 h-2 rounded-full shrink-0 ${agentMultipleQueues ? 'bg-amber-500' : 'bg-green-500'}`} />
                                                    <span>{agentMultipleQueues ? 'Impresora detectada con varias colas' : 'Impresora lista'}</span>
                                                    {agentPrinters.length > 0 && (
                                                        <span className="text-xs text-green-600">
                                                            ({agentPrinters.join(', ')})
                                                        </span>
                                                    )}
                                                </div>
                                                {agentMultipleQueues && (
                                                    <p className="text-xs text-amber-700 mt-1">
                                                        SamiGen usará USB directo. No elimines puertos ni impresoras; cierra 4BarCode antes de imprimir desde SamiGen si está trabajando.
                                                        {agentQueues.length > 0 && ` Colas detectadas: ${agentQueues.map((queue) => queue.name || queue.portName).join(', ')}.`}
                                                    </p>
                                                )}
                                                {agentCheckIssue && (
                                                    <p className="text-xs text-green-600 mt-1">
                                                        Ultima comprobacion lenta o intermitente. Se mantiene la conexion porque el agente respondio recientemente.
                                                    </p>
                                                )}
                                            </div>
                                        ) : (
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                                                    <span><strong>Conectar impresora</strong></span>
                                                </div>
                                                <p className="text-xs text-amber-600 mt-1">
                                                    El agente est&aacute; corriendo pero no detecta la impresora USB.
                                                    Verifica que la 3nStar (4BARCODE 4B-2054TG) est&eacute; conectada y encendida.
                                                </p>
                                            </div>
                                        )
                                    ) : agentOnline === false ? (
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                                                <span><strong>Agente no instalado o no iniciado</strong></span>
                                            </div>
                                            <p className="text-xs text-amber-600 mt-1">
                                                Esta PC necesita el agente local para enviar etiquetas a la impresora USB.
                                            </p>
                                            <div className="mt-3 flex flex-wrap items-center gap-2">
                                                <a
                                                    href={PRINT_AGENT_DOWNLOAD_URL}
                                                    download
                                                    className="inline-flex h-8 items-center justify-center rounded-md border border-amber-300 bg-white px-3 text-xs font-medium text-amber-700 shadow-xs transition-colors hover:bg-amber-100"
                                                >
                                                    <Download className="w-3.5 h-3.5 mr-1" />
                                                    Descargar agente de impresi&oacute;n
                                                </a>
                                                <a
                                                    href={PRINT_AGENT_PORTABLE_URL}
                                                    download
                                                    className="inline-flex h-8 items-center justify-center rounded-md border border-amber-200 bg-amber-50 px-3 text-xs font-medium text-amber-700 transition-colors hover:bg-amber-100"
                                                >
                                                    ZIP portable
                                                </a>
                                                <Button variant="ghost" size="sm" onClick={checkAgent} className="h-8 text-amber-700 hover:bg-amber-100">
                                                    Probar de nuevo
                                                </Button>
                                            </div>
                                            <ol className="text-xs text-amber-600 mt-3 ml-4 list-decimal space-y-1">
                                                <li>Descarga e instala el agente en esta PC.</li>
                                                <li>Conecta y enciende la impresora 3nStar/4BARCODE.</li>
                                                <li>Vuelve a esta pantalla y presiona <strong>Probar</strong>.</li>
                                            </ol>
                                            <p className="text-xs text-amber-600 mt-2">
                                                Si el instalador es bloqueado, descarga el ZIP portable, extrae la carpeta y ejecuta <code className="bg-amber-100 px-1 rounded">install-agent.cmd</code>.
                                            </p>
                                        </div>
                                    ) : (
                                        <span>Verificando conexi&oacute;n...</span>
                                    )}
                            </div>
                            )}

                            {selectedPrintTransport === 'webusb' && (
                                <div className={`rounded-xl px-4 py-3 text-sm border ${
                                    webUsbConnection
                                        ? 'bg-green-50 border-green-200 text-green-700'
                                        : webUsbSupported
                                        ? 'bg-amber-50 border-amber-200 text-amber-700'
                                        : 'bg-slate-50 border-slate-200 text-slate-500'
                                }`}>
                                    {webUsbConnection ? (
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className="w-2 h-2 rounded-full bg-green-500 shrink-0" />
                                                <span>WebUSB conectado</span>
                                                <span className="text-xs text-green-600">({webUsbConnection.deviceName})</span>
                                            </div>
                                            <p className="text-xs text-green-600 mt-1">
                                                La etiqueta se enviara directo por USB desde Chrome/Edge, sin usar el agente local.
                                            </p>
                                        </div>
                                    ) : webUsbSupported ? (
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                                                <span><strong>Conectar impresora por WebUSB</strong></span>
                                            </div>
                                            <p className="text-xs text-amber-600 mt-1">
                                                Presiona conectar y selecciona la 4BARCODE 4B-2054TG cuando Chrome/Edge muestre el permiso USB.
                                            </p>
                                            {webUsbIssue && (
                                                <p className="text-xs text-amber-700 mt-2">{webUsbIssue}</p>
                                            )}
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={connectWebUsbPrinter}
                                                disabled={webUsbConnecting}
                                                className="mt-3 h-8 border-amber-300 text-amber-700 hover:bg-amber-100"
                                            >
                                                {webUsbConnecting ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Printer className="w-3.5 h-3.5 mr-1" />}
                                                Conectar impresora USB
                                            </Button>
                                        </div>
                                    ) : (
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                                                <span><strong>WebUSB no soportado</strong></span>
                                            </div>
                                            <p className="text-xs text-slate-500 mt-1">
                                                Usa Chrome o Edge actualizado en HTTPS, o cambia a USB directo con agente local.
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Product table — only after search */}
            {!hasSearched ? (
                <div className="flex flex-col items-center justify-center py-20 text-slate-400 border-2 border-dashed border-slate-200 rounded-xl">
                    <Search className="w-12 h-12 mb-3 text-slate-300" />
                    <p className="text-lg font-medium">Escribe el código o la descripción y presiona <strong>Buscar</strong></p>
                    <p className="text-sm">La plantilla de {documentTypeLabel} se asigna según el producto o el proyecto</p>
                </div>
            ) : loading ? (
                <div className="flex items-center justify-center py-20">
                    <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
                </div>
            ) : products.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-slate-400 border-2 border-dashed border-slate-200 rounded-xl">
                    <X className="w-12 h-12 mb-3 text-slate-300" />
                    <p className="text-lg font-medium">Sin resultados</p>
                    <p className="text-sm">Prueba con otro código o descripción</p>
                </div>
            ) : (
                <>
                {(unavailableCount > 0 || coreResultsTruncated || searchMeta?.datasetLimitReached) && (
                    <div className="flex flex-col gap-1 -mt-3 text-xs text-amber-600">
                        {coreResultsTruncated && (
                            <p>Mostrando {searchMeta?.coreLimit} de {searchMeta?.coreTotal} productos del catálogo. Escribe un término más específico.</p>
                        )}
                        {searchMeta?.datasetLimitReached && (
                            <p>Hay más registros de proyectos que coinciden. Escribe un término más específico.</p>
                        )}
                        {unavailableCount > 0 && (
                            <p>{unavailableCount} registro(s) no se pueden imprimir en esta tanda; el motivo aparece debajo del nombre.</p>
                        )}
                    </div>
                )}
                <PrintRecordTable
                    records={products}
                    rowStates={recordRowStates}
                    selectedIds={selectedIds}
                    onToggle={toggleRecordSelection}
                    onToggleAll={toggleAllCompatibleRecords}
                    onPreview={handlePreviewRecord}
                />
                </>
            )}

            <PrintPreviewDialog
                preview={preview}
                onClose={() => { if (!isPrinting) closePreview() }}
                actions={previewJob && (
                    <PrintPreviewActions
                        ofNumber={previewJob.usesOfNumber ? previewJob.ofNumber : null}
                        sizeLabel={formatPrintSizeCm(previewJob.template)}
                        copies={previewJob.copies}
                        maxCopies={MAX_PRINT_COPIES}
                        issue={previewPrintIssue}
                        disabled={preview.loading || preview.error !== null}
                        printing={isPrinting}
                        onOfNumberChange={handlePreviewOfNumberChange}
                        onCopiesChange={(value) => setPreviewJob({ ...previewJob, copies: parsePrintCopyCount(value) })}
                        onPrint={() => { void printFromPreview() }}
                    />
                )}
            />

            {/* Sticky footer with print button */}
            {selectedIds.length > 0 && selectedTemplate && (
                <div className="sticky bottom-2 z-20 sm:bottom-4">
                    <div className="flex flex-col gap-3 bg-white border border-slate-200 rounded-2xl shadow-xl px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-4">
                        <div className="flex items-center gap-3">
                            <div className="w-9 h-9 bg-indigo-600 rounded-full flex items-center justify-center text-white text-sm font-bold shrink-0">
                                {selectedIds.length}
                            </div>
                            <div>
                                <p className="text-sm font-semibold text-slate-800">
                                    {selectedIds.length} {selectedIds.length > 1 ? recordLabelPlural : recordLabel} seleccionado{selectedIds.length > 1 ? 's' : ''}
                                    {' \u00b7 '}
                                    {copies} copia{copies > 1 ? 's' : ''} c/u
                                    {' \u00b7 '}
                                    {requiresAgent ? (usesWebUsb ? 'WEB USB' : '3NSTAR') : 'IMPRESORA DEL SISTEMA'}
                                </p>
                                {hasWarnings ? (
                                    <p className="text-xs text-amber-600 flex items-center gap-1 mt-0.5">
                                        <XCircle className="w-3 h-3" />
                                        {warnings.filter(w => w.issues.length > 0).length} con datos incompletos
                                    </p>
                                ) : selectedPrintIssue ? (
                                    <p className="text-xs text-amber-600 mt-0.5">{selectedPrintIssue}</p>
                                ) : !requiresAgent && documentType === 'label' ? (
                                    <p className="text-xs text-amber-600 mt-0.5">
                                        Esta etiqueta no está configurada para la 3nStar: se abrirá el diálogo de impresión del sistema
                                    </p>
                                ) : (
                                    <p className="text-xs text-green-600 mt-0.5">Listo para imprimir</p>
                                )}
                            </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 max-sm:[&>button]:flex-1">
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setSelectedIds([])}
                                className="text-slate-500 hover:text-slate-700"
                            >
                                <X className="w-4 h-4 mr-1" />
                                Limpiar
                            </Button>
                            <Button
                                onClick={startPrinting}
                                disabled={
                                    isPrinting ||
                                    selectedProducts.length === 0 ||
                                    selectedPrintIssue !== null
                                }
                                className="bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm"
                                title={selectedPrintIssue ?? undefined}
                            >
                                <Printer className="w-4 h-4 mr-2" />
                                Imprimir ({selectedIds.length})
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* OF entry dialog */}
            <Dialog open={showOfEntryDialog} onOpenChange={(open) => {
                if (isPrinting) return
                setShowOfEntryDialog(open)
                if (!open) setOfEntries({})
            }}>
                <DialogContent className="sm:max-w-3xl rounded-2xl max-h-[85dvh] flex flex-col overflow-hidden">
                    <DialogHeader className="shrink-0">
                        <DialogTitle className="flex items-center gap-2 text-lg">
                            <FileText className="w-5 h-5 text-indigo-500" />
                            Orden de fabricacion (OF)
                        </DialogTitle>
                        <DialogDescription>
                            Ingresa OF de 4 digitos y copias por cada producto seleccionado.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="overflow-y-auto flex-1 min-h-0 divide-y divide-slate-100 border-y border-slate-100">
                        {selectedProducts.map((product) => {
                            const entries = ofEntries[product.id] ?? []

                            return (
                                <div key={product.id} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(300px,390px)] gap-3 px-1 py-3 sm:items-start">
                                    <div className="min-w-0">
                                        <p className="font-mono text-sm font-semibold text-slate-800 truncate">
                                            {product.code}
                                        </p>
                                        {product.final_name_es && (
                                            <p className="text-xs text-slate-500 truncate">{product.final_name_es}</p>
                                        )}
                                    </div>
                                    <div className="space-y-2">
                                        <div className="grid grid-cols-[minmax(0,1fr)_36px_84px_36px] gap-2 px-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                                            <span>OF</span>
                                            <span aria-hidden="true" />
                                            <span>Copias</span>
                                            <span aria-hidden="true" />
                                        </div>
                                        {entries.map((entry, entryIndex) => {
                                            const invalidOf = !isValidOfNumber(entry.ofNumber)
                                            const duplicateOf = isDuplicateOfNumber(entries, entry.ofNumber)
                                            const hasOfIssue = invalidOf || duplicateOf

                                            return (
                                                <div key={entry.id} className="grid grid-cols-[minmax(0,1fr)_36px_84px_36px] gap-2 items-start">
                                                    <div>
                                                        <Input
                                                            value={entry.ofNumber}
                                                            inputMode="numeric"
                                                            maxLength={4}
                                                            placeholder="1234"
                                                            onChange={(event) => updateOfEntry(product.id, entry.id, {
                                                                ofNumber: normalizeOfNumberInput(event.target.value),
                                                            })}
                                                            className={`h-9 font-mono text-center ${hasOfIssue ? 'border-rose-300 focus-visible:ring-rose-200' : ''}`}
                                                            aria-label={`OF ${product.code} ${entryIndex + 1}`}
                                                        />
                                                        {hasOfIssue && (
                                                            <p className="mt-1 text-[11px] text-rose-600">
                                                                {duplicateOf ? 'OF repetida' : '4 digitos requeridos'}
                                                            </p>
                                                        )}
                                                    </div>
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="icon"
                                                        onClick={() => addOfEntry(product.id)}
                                                        className="h-9 w-9"
                                                        aria-label={`Agregar OF ${product.code}`}
                                                        title="Agregar OF"
                                                    >
                                                        <Plus className="h-4 w-4" />
                                                    </Button>
                                                    <Input
                                                        type="number"
                                                        min={MIN_PRINT_COPIES}
                                                        max={MAX_PRINT_COPIES}
                                                        value={entry.copies}
                                                        onChange={(event) => updateOfEntry(product.id, entry.id, {
                                                            copies: parsePrintCopyCount(event.target.value),
                                                        })}
                                                        className="h-9 text-center"
                                                        aria-label={`Copias ${product.code} ${entryIndex + 1}`}
                                                    />
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() => removeOfEntry(product.id, entry.id)}
                                                        disabled={entries.length <= 1}
                                                        className="h-9 w-9 text-slate-400 hover:text-rose-600 disabled:opacity-30"
                                                        aria-label={`Quitar OF ${product.code} ${entryIndex + 1}`}
                                                        title="Quitar OF"
                                                    >
                                                        <X className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            )
                                        })}
                                    </div>
                                </div>
                            )
                        })}
                    </div>

                    <DialogFooter className="shrink-0 gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => {
                                setShowOfEntryDialog(false)
                                setOfEntries({})
                            }}
                            disabled={isPrinting}
                        >
                            Cancelar
                        </Button>
                        <Button
                            type="button"
                            onClick={startPrintingWithOfEntries}
                            disabled={isPrinting || selectedProducts.length === 0 || invalidOfProducts.length > 0}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white"
                        >
                            <Printer className="w-4 h-4 mr-2" />
                            Continuar e imprimir
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Print progress dialog */}
            <Dialog open={showPrintDialog} onOpenChange={(open) => { if (!isPrinting) setShowPrintDialog(open) }}>
                <DialogContent className="sm:max-w-lg rounded-2xl max-h-[80dvh] flex flex-col overflow-hidden">
                    <DialogHeader className="shrink-0">
                        <DialogTitle className="flex items-center gap-2 text-lg">
                            <Printer className="w-5 h-5 text-indigo-500" />
                            Enviando a impresi&oacute;n
                            {isPrinting && <Loader2 className="w-4 h-4 animate-spin text-indigo-500 ml-1" />}
                        </DialogTitle>
                    </DialogHeader>
                    <div className="overflow-y-auto flex-1 min-h-0 divide-y divide-slate-50">
                        {printItems.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-12 text-slate-400">
                                <Printer className="w-12 h-12 mb-3 opacity-30" />
                                <p className="text-sm">Preparando documentos...</p>
                            </div>
                        ) : (
                            printItems.map((item) => (
                                <div key={item.id} className={`flex items-center gap-3 px-4 py-3 ${
                                    item.status === 'printing' ? 'bg-indigo-50/50' :
                                    item.status === 'done' ? 'bg-green-50/30' :
                                    item.status === 'error' ? 'bg-red-50/30' : ''
                                }`}>
                                    {statusIcon(item.status)}
                                    <div className="flex-1 min-w-0">
                                        <p className="font-mono text-sm font-semibold text-slate-800 truncate">
                                            {item.product.code}
                                        </p>
                                        {item.product.final_name_es && (
                                            <p className="text-xs text-slate-400 truncate">{item.product.final_name_es}</p>
                                        )}
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            {item.ofNumber ? `OF ${item.ofNumber} - ` : ''}{item.copies} impresion{item.copies > 1 ? 'es' : ''}
                                        </p>
                                        {item.error && (
                                            <p className="text-xs text-red-500 mt-0.5">{item.error}</p>
                                        )}
                                    </div>
                                    <Badge variant={
                                        item.status === 'done' ? 'default' :
                                        item.status === 'error' ? 'destructive' :
                                        item.status === 'printing' ? 'secondary' : 'outline'
                                    } className="text-[10px]">
                                        {item.status === 'done' ? 'Enviado' :
                                         item.status === 'error' ? 'Error' :
                                         item.status === 'printing' ? 'Imprimiendo...' : 'Pendiente'}
                                    </Badge>
                                </div>
                            ))
                        )}
                    </div>
                    {!isPrinting && (
                        <div className="flex justify-end pt-3 border-t border-slate-100">
                            <Button onClick={() => setShowPrintDialog(false)} variant="outline">
                                Cerrar
                            </Button>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    )
}
