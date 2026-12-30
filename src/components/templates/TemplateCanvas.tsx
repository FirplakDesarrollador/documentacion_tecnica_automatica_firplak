'use client'

import React, { useState, useRef, useEffect, useLayoutEffect, MouseEvent, useCallback, useMemo } from 'react'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Save, Type, Image as ImageIcon, Box, Move, Loader2, Eye, EyeOff, Minus, AlignHorizontalSpaceAround, AlignVerticalSpaceAround, AlignHorizontalJustifyStart, AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignVerticalJustifyEnd, AlignHorizontalDistributeCenter, AlignVerticalDistributeCenter, Undo2, Redo2, Copy, Crosshair, Trash2, Shuffle, LayoutGrid, Combine, FileEdit, AlertTriangle, CheckCircle2, ShieldAlert, ZoomIn, ZoomOut, QrCode, Search, X, Barcode, Braces, BringToFront, ClipboardPaste, Group, ImagePlay, Layers, Lock, LockOpen, Maximize, PanelRight, Pencil, SendToBack, Square, Ungroup } from 'lucide-react'
import { toast } from 'sonner'
import { updateTemplate, getRandomPreviewProduct, validateExportFilenameLength, getTemplateLinkedDatasetsAction, getPublicDocumentQrOptionsAction, resolvePublicDocumentUrlsForProductAction } from '@/app/templates/actions'
import {
    getRandomTemplatePreviewTarget,
    getTemplateLongestPreview,
    getTemplatePreviewTarget,
    getTemplateVariableValues,
    searchTemplatePreviewTargets,
    type TemplatePreviewSource,
    type TemplatePreviewTargetOption,
} from '@/app/templates/previewActions'
import { getDatasetsAction, FieldDef } from '@/app/datasets/actions'
import { resolveAssetsAction } from '@/app/generate/actions'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { enrichProductDataWithIcons } from '@/lib/engine/productUtils'
import { PIXELS_PER_MM } from '@/lib/constants'
import {
    DEFAULT_MEDIA_GAP_MM,
    PRINT_TARGET_3NSTAR,
    PRINT_TARGET_STANDARD,
    normalizePrintTarget,
    resolveThermalPrintLayout,
    suggestThreeNStarMedia,
    type PrintTarget,
} from '@/lib/printLayout'
import { hydrateText, getVariableValue } from '@/lib/export/exportUtils'
import { getClientsAction } from '@/app/configuration/clients/actions'
import { resolveZoneHomeEnAction } from '@/app/configuration/glossary/actions'
import { getNamingVariableCatalogAction } from '@/app/rules/actions'
import {
    BASE_NAMING_VARIABLE_FIELDS,
    NAMING_VARIABLE_SOURCE_LABELS,
    type NamingVariableField,
    type NamingVariableSource,
} from '@/lib/engine/namingVariableCatalog'
import { getRegisteredTemplateFont, getTemplateFontCssStack, getTemplateFontLabel, getTextFontCssStack, normalizeTemplateFontFamily, TEMPLATE_FONT_OPTIONS, type TemplateFontFamily } from '@/lib/templates/templateTypography'
import Image from 'next/image'
import BarcodeElement from '@/components/export/BarcodeElement'
import QrCodeElement from '@/components/export/QrCodeElement'
import {
    EAN13_DIGIT_GAP_OPTIONS_MM,
    EAN13_DIGIT_SIZE_OPTIONS_PERCENT,
    resolveBarcodeFormat,
    resolveEan13DigitGapMm,
    resolveEan13DigitSizePercent,
} from '@/lib/export/barcodeUtils'
import { BARCODE_FONT_OPTIONS, resolveBarcodeFont, type BarcodeFontFamily } from '@/lib/export/barcodeTypography'
import { extractTemplateVariables } from '@/lib/templates/templateVariables'
import { getExternalDatasetDefaultExportFilenameFormat } from '@/lib/templates/externalDatasetCompatibility'
import { applyTemplateTextTransform, resolveCssTextTransform, type TemplateTextTransform } from '@/lib/templates/textTransforms'
import { getRectangleStyle } from '@/lib/templates/rectangleStyle'
import { moveRectangleWithinCanvas, resizeRectangleWithinCanvas } from '@/lib/templates/rectangleBounds'
import { buildPrintRuntimePreviewValues, PRINT_RUNTIME_VARIABLE_KEYS, PRINT_RUNTIME_VARIABLE_OPTIONS } from '@/lib/templates/printRuntimeVariables'
import { expandLabelBoxProducts } from '@/lib/engine/labelParts'
import { collectRelatedDocumentQrSlots, resolveFixedDocumentQrUrl } from '@/lib/templates/documentQrFields'
import {
    alignElements,
    cloneElements,
    collectForCopy,
    distributeElements,
    expandToLayoutGroups,
    getBounds,
    getElementsInArea,
    getElementSnapLines,
    moveLayers,
    removeElements,
    sameGeometry,
    setLayoutGroup,
    snapBox,
    snapResize,
    type Alignment,
    type Box as ElementBox,
    type LayerMove,
    type SnapLine,
} from '@/lib/templates/elementOperations'
import { getPageElements, getTemplatePageCount, placeOnPage, TEMPLATE_PAGES, updatePageElements, type TemplatePage } from '@/lib/templates/templatePages'
import { normalizePrintDocumentType } from '@/lib/templates/printDocumentSelection'
import {
    clearWholeBox,
    formatWholeBox,
    loadContent,
    normalizeFontWeight,
    readFormat,
    serializeContent,
    type TextFormat,
    type TextFormatState,
} from '@/lib/templates/richTextFormatting'
import { COMPOSITE_PREVIEW_KEY, composeLongestPreview, getPreviewFields } from '@/lib/templates/longestPreview'
import { filterVisibleElements, type VisibilityRule } from '@/lib/templates/visibilityRule'
import { MinimumFontNotice } from '@/components/templates/editor/MinimumFontNotice'
import { VisibilityRuleEditor } from '@/components/templates/editor/VisibilityRuleEditor'
import { CanvasContextMenu, type ContextAction } from '@/components/templates/editor/CanvasContextMenu'
import { IconButton, ToolDivider } from '@/components/templates/editor/EditorControls'
import { GuidesPopover } from '@/components/templates/editor/GuidesPopover'
import { getLayerTypeLabel, LayersPanel } from '@/components/templates/editor/LayersPanel'
import { RichTextSurface, type RichTextHandle } from '@/components/templates/editor/RichTextSurface'
import { TextFormatBar, type ApplyFormat } from '@/components/templates/editor/TextFormatBar'
import { useCanvasGuides } from '@/components/templates/editor/useCanvasGuides'
import {
    CATALOG_SCOPE_OPTIONS,
    extractTemplateScopeBindings,
    filterNamingVariableFieldsForCatalogScope,
    formatCatalogScopeValidationIssue,
    getCatalogScopeLabel,
    isCoreCatalogDataSource,
    isNamingVariableAvailableForCatalogScope,
    normalizeCatalogScope,
    validateTemplateScopeBindings,
    type CatalogScope,
} from '@/lib/templates/catalogScope'

export type TemplateElementType = 'text' | 'dynamic_text' | 'image' | 'barcode' | 'document_qr' | 'box' | 'rectangle' | 'dashed_line' | 'dynamic_image' | 'icon_group'
type TemplateBrandScope = 'firplak' | 'private_label'
type PropertiesPanelTab = 'element' | 'template' | 'layers'

export interface TemplateElement {
    id: string
    type: TemplateElementType
    x: number
    y: number
    width: number
    height: number
    content?: string
    dataField?: string
    fontSize?: number // in pt now
    fontWeight?: string // e.g., 'normal', 'medium', 'bold'
    fontStyle?: string // 'normal' | 'italic'
    textAlign?: 'left' | 'center' | 'right'
    textRotation?: 0 | 90 | 180 | 270
    verticalAlign?: 'top' | 'middle' | 'bottom'
    fontFamily?: string
    textFontFamily?: TemplateFontFamily
    borderStyle?: 'solid' | 'dashed' | 'dotted' // used for lines/boxes
    borderWidth?: number
    lineOrientation?: 'horizontal' | 'vertical' // dashed_line only
    required?: boolean
    /** Sin regla, el elemento se muestra siempre. */
    visibleWhen?: VisibilityRule
    lineHeight?: number
    letterSpacing?: number
    textTransform?: TemplateTextTransform
    color?: string
    backgroundColor?: string
    fillEnabled?: boolean
    outlineEnabled?: boolean
    outlineColor?: string
    // dynamic_image specific fields
    caption?: string                                      // Free text displayed below the icon (supports \n for line breaks)
    captionFontSize?: number                             // pt, default 6.5
    captionTextAlign?: 'left' | 'center' | 'right'      // default 'center'
    iconSizeMM?: number                                  // fixed size in mm (e.g. 15, 20)
    captionGapMM?: number                                // space between icon and caption in mm
    
    // icon_group specific fields
    groupId?: string
    /** Solo fichas técnicas. Sin valor, el elemento va en la hoja 1. */
    pageNumber?: TemplatePage
    // Solo para el editor: la exportación los ignora
    layoutGroupId?: string
    locked?: boolean
    groupGapMM?: number
    groupAlign?: 'flex-start' | 'center' | 'flex-end' | 'space-between'
    groupWrap?: boolean
    barcodeFormat?: 'ean13' | 'code128'
    barcodeXDimensionMm?: number
    barcodeBarHeightMm?: number
    barcodeQuietZoneX?: number
    barcodeFontFamily?: BarcodeFontFamily
    barcodeDigitGapMm?: number
    barcodeDigitSizePercent?: number
    barcodeOrientation?: 'horizontal' | 'vertical'
    barcodeValue?: string | null
    barcodeSvg?: string | null
    barcodeError?: string | null
    barcodeFormatResolved?: 'ean13' | 'code128'
    documentQrMode?: 'related' | 'fixed'
    documentSlot?: string | null
    publicSlug?: string | null
    qrValue?: string | null
    qrSvg?: string | null
    qrError?: string | null
    qrHidden?: boolean | null
}


const MAX_HISTORY = 100
const HISTORY_GROUP_MS = 800
const DRAG_THRESHOLD_PX = 3
const SNAP_DISTANCE_PX = 6
const MIN_CANVAS_ZOOM = 0.25
const MAX_CANVAS_ZOOM = 4
const CANVAS_ZOOM_STEP = 0.25
const WORKBENCH_PADDING_PX = 32

const FONT_WEIGHT_OPTIONS = [
    { value: '300', label: 'Light' },
    { value: '400', label: 'Normal' },
    { value: '500', label: 'Semi B' },
    { value: '700', label: 'Bold' },
    { value: '900', label: 'Black' },
]

const isTextElement = (element: { type: TemplateElementType }) => element.type === 'text' || element.type === 'dynamic_text'

function getElementTextFormat(element: TemplateElement): TextFormat {
    return {
        fontSize: element.fontSize || 12,
        fontWeight: normalizeFontWeight(element.fontWeight),
        fontStyle: element.fontStyle === 'italic' ? 'italic' : 'normal',
        underline: false,
        letterSpacing: element.letterSpacing || 0,
        lineHeight: element.lineHeight || 1.2,
        textAlign: element.textAlign || 'left',
    }
}

function createTextRoot(element: TemplateElement): HTMLElement {
    const root = document.createElement('div')
    loadContent(root, element.type === 'dynamic_text' ? `{${element.dataField}}` : element.content || '')
    return root
}

/** Aplica un formato a toda la caja de texto, sin entrar a editarla. */
function formatTextElement(element: TemplateElement, ...[prop, update]: Parameters<ApplyFormat>): TemplateElement {
    const root = createTextRoot(element)
    const next = formatWholeBox(root, getElementTextFormat(element), prop, update)
    const boxValue = prop === 'underline' ? {} : { [prop]: next[prop] }
    return { ...element, ...boxValue, ...(element.type === 'text' ? { content: serializeContent(root) } : {}) }
}

function clearTextElementFormat(element: TemplateElement): TemplateElement {
    const cleared = { ...element, fontWeight: 'normal', fontStyle: 'normal', letterSpacing: 0, lineHeight: 1.2 }
    if (element.type !== 'text') return cleared
    const root = createTextRoot(element)
    clearWholeBox(root)
    return { ...cleared, content: serializeContent(root) }
}

type PreviewData = Record<string, unknown>

type VariableOption = {
    key: string
    label: string
}

type VariableOptionGroup = {
    group: string
    options: VariableOption[]
}

type PublicDocumentQrOption = {
    documentSlot: string
    documentLabel: string
    slugPrefix: string
    publicSlug: string
    publicUrl: string
}

const TEMPLATE_RESULT_VARIABLE_FIELDS: NamingVariableField[] = [
    { field: 'final_base_name_es', label: 'Nombre base final ES', type: 'text', source: 'version' },
    { field: 'final_base_name_en', label: 'Nombre base final EN', type: 'text', source: 'version' },
    { field: 'final_complete_name_es', label: 'Nombre completo final ES', type: 'text', source: 'sku' },
    { field: 'final_complete_name_en', label: 'Nombre completo final EN', type: 'text', source: 'sku' },
    { field: 'sap_description_recommended_es', label: 'Descripcion SAP recomendada ES', type: 'text', source: 'sku' },
    { field: 'sap_description_recommended_en', label: 'Descripcion SAP recomendada EN', type: 'text', source: 'sku' },
    { field: 'product_barcode', label: 'EAN propio del producto', type: 'text', source: 'sku' },
    { field: 'sap_kit_code', label: 'Código del kit relacionado', type: 'text', source: 'sku_attrs' },
    { field: 'sap_kit_description', label: 'Descripción del kit relacionado', type: 'text', source: 'sku_attrs' },
    { field: 'sap_kit_barcode', label: 'EAN del kit relacionado', type: 'text', source: 'sku_attrs' },
]

const TEMPLATE_COMPATIBILITY_VARIABLE_GROUP: VariableOptionGroup = {
    group: 'Compatibilidad',
    options: [
        { key: 'final_name_es', label: 'Alias: final_name_es' },
        { key: 'final_name_en', label: 'Alias: final_name_en' },
        { key: 'sap_description', label: 'Alias: sap_description' },
        { key: 'color', label: 'Alias: color' },
        { key: 'name_color_sap', label: 'Alias: name_color_sap' },
    ],
}

const PRINT_RUNTIME_VARIABLE_GROUP: VariableOptionGroup = {
    group: 'Impresion',
    options: PRINT_RUNTIME_VARIABLE_OPTIONS,
}

function buildTemplateVariableGroups(fields: NamingVariableField[], scope: CatalogScope): VariableOptionGroup[] {
    const fieldsBySource = fields.reduce((acc, field) => {
        const source = field.source || 'ref_attrs'
        if (!acc[source]) acc[source] = []
        acc[source].push(field)
        return acc
    }, {} as Record<NamingVariableSource, NamingVariableField[]>)

    const groups = (Object.keys(NAMING_VARIABLE_SOURCE_LABELS) as NamingVariableSource[])
        .map(source => ({
            group: NAMING_VARIABLE_SOURCE_LABELS[source],
            options: (fieldsBySource[source] || [])
                .map(field => ({ key: field.field, label: field.label }))
                .sort((a, b) => a.label.localeCompare(b.label, 'es')),
        }))
        .filter(group => group.options.length > 0)

    const compatibilityOptions = TEMPLATE_COMPATIBILITY_VARIABLE_GROUP.options.filter((option) => (
        isNamingVariableAvailableForCatalogScope(option.key, scope)
    ))

    return [
        ...groups,
        PRINT_RUNTIME_VARIABLE_GROUP,
        ...(compatibilityOptions.length > 0
            ? [{ ...TEMPLATE_COMPATIBILITY_VARIABLE_GROUP, options: compatibilityOptions }]
            : []),
    ]
}

function getDefaultDataFieldForScope(type: TemplateElementType, scope: CatalogScope): string | undefined {
    if (type === 'dynamic_text') {
        if (scope === 'family') return 'product_type'
        if (scope === 'reference') return 'product_name'
        if (scope === 'version') return 'final_base_name_es'
        return 'final_name_es'
    }

    if (type === 'dynamic_image') return scope === 'family' ? undefined : 'icon_rh'
    if (type === 'barcode') return scope === 'sku' ? 'product_barcode' : undefined
    return undefined
}

function renderVariableOptionGroups(groups: VariableOptionGroup[]) {
    return groups.map(group => (
        <optgroup key={group.group} label={group.group}>
            {group.options.map(opt => (
                <option key={opt.key} value={opt.key}>{opt.label}</option>
            ))}
        </optgroup>
    ))
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseMaybeJson(value: unknown): unknown {
    if (typeof value !== 'string') return value

    try {
        return JSON.parse(value)
    } catch {
        return null
    }
}

function getSchemaColumns(raw: unknown): DatasetSchemaColumn[] {
    if (Array.isArray(raw)) {
        return raw.filter(isRecord)
    }

    if (isRecord(raw) && Array.isArray(raw.columns)) {
        return raw.columns.filter(isRecord)
    }

    return []
}

function getSchemaCodeField(raw: unknown): string | null {
    if (!isRecord(raw) || !isRecord(raw.fieldMap)) return null
    return typeof raw.fieldMap.code === 'string' ? raw.fieldMap.code : null
}

function getSelectedSchemaColumns(raw: unknown): string[] {
    if (!isRecord(raw) || !Array.isArray(raw.selectedColumns)) return []
    return raw.selectedColumns.filter((column): column is string => typeof column === 'string')
}

function mapSchemaColumnToFieldDef(column: DatasetSchemaColumn, codeField: string | null = null): FieldDef | null {
    const key = String(column.key ?? column.original ?? '').trim()
    const original = String(column.original ?? column.key ?? '').trim()

    if (!key || !original) return null

    return {
        key,
        label: String(column.label ?? column.key ?? column.original ?? '').replace(/_/g, ' '),
        original,
        is_identifier: Boolean(column.is_identifier) || (codeField ? original === codeField : false),
    }
}

function buildFieldDefsFromSchema(raw: unknown, codeField: string | null = null): FieldDef[] {
    return getSchemaColumns(raw)
        .map((column) => mapSchemaColumnToFieldDef(column, codeField))
        .filter((column): column is FieldDef => Boolean(column))
}

function buildSchemaKeySet(raw: unknown): Set<string> {
    return buildFieldDefsFromSchema(raw).reduce((keys, column) => {
        keys.add(column.key)
        return keys
    }, new Set<string>())
}

function migrateStoredTemplateElement(raw: unknown): TemplateElement {
    const element = (isRecord(raw) ? raw : {}) as unknown as TemplateElement

    if (element.type !== 'barcode') return element

    const dataField = element.dataField || 'barcode_text'
    const barcodeFormat = element.barcodeFormat || (dataField === 'code' ? 'code128' : 'ean13')

    return {
        ...element,
        dataField,
        barcodeFormat,
        barcodeOrientation: element.barcodeOrientation === 'vertical' ? 'vertical' : 'horizontal',
        backgroundColor: typeof element.backgroundColor === 'string' ? element.backgroundColor : 'transparent',
        barcodeXDimensionMm: element.barcodeXDimensionMm ?? 0.33,
        barcodeBarHeightMm: element.barcodeBarHeightMm ?? 20,
        barcodeQuietZoneX: element.barcodeQuietZoneX ?? 10,
    }
}

function parseTemplateElementsJson(elementsJson: string): TemplateElement[] {
    try {
        const parsed = JSON.parse(elementsJson)
        return Array.isArray(parsed) ? parsed.map(migrateStoredTemplateElement) : []
    } catch (error) {
        console.error('Failed to parse template elements', error)
        return []
    }
}

type AssetItem = {
    id?: string
    name?: string
    file_path?: string
    type?: string
} & Record<string, unknown>

type TemplateData = {
    id: string
    width_mm: number
    height_mm: number
    elements_json: string
    name?: string
    data_source?: string
    template_font_family?: string
    secondary_font_family?: string | null
    export_formats?: string
    export_filename_format?: string
    brand_scope?: string
    private_label_client_name?: string
    catalog_scope?: CatalogScope | null
    print_target?: string
    media_width_mm?: number | string | null
    media_length_mm?: number | string | null
    media_gap_mm?: number | string | null
} & Record<string, unknown>

type DatasetSchemaColumn = Record<string, unknown> & {
    key?: string
    label?: string
    original?: string
    is_identifier?: boolean
}

type OverflowTextProps = {
    text: string
    textAlign?: 'left' | 'center' | 'right'
    verticalAlign?: 'top' | 'middle' | 'bottom'
    isPreviewMode: boolean
    type: TemplateElementType
    previewData?: PreviewData | null
    dataField?: string
    fontSize?: number
    lineHeight?: number
    letterSpacing?: number
    width?: number
    height?: number
    textTransform?: TemplateTextTransform
}

function OverflowText({ text, textAlign = 'left', verticalAlign = 'middle', isPreviewMode, type, previewData, dataField, fontSize, lineHeight, letterSpacing, width, height, textTransform }: OverflowTextProps) {
    const textRef = useRef<HTMLDivElement>(null)
    const [isOverflowing, setIsOverflowing] = useState(false)
    const [adjustedFontSize, setAdjustedFontSize] = useState<number>(fontSize || 12)

    // Regex replacement for rich text variables
    const displayText = React.useMemo(() => {
        if (!isPreviewMode || !previewData) return text

        const resolvePreviewVariable = (varName: string) => {
            const value = getVariableValue(previewData, varName)
            if (value || varName === PRINT_RUNTIME_VARIABLE_KEYS.partesTexto) return value
            return '[VACÍO]'
        }

        if (type === 'dynamic_text') {
            const varName = text.replace(/[{}]/g, '');
            const value = resolvePreviewVariable(varName);
            return applyTemplateTextTransform(value, textTransform, previewData)
        }

        let interpolated = text
        const matches = text.match(/\{[^}]+\}/g)
        if (matches) {
            matches.forEach(match => {
                const varName = match.slice(1, -1)
                interpolated = interpolated.replace(match, resolvePreviewVariable(varName))
            })
        }
        return applyTemplateTextTransform(interpolated, textTransform, previewData)
    }, [text, isPreviewMode, previewData, type, textTransform])

    // Initialize/Reset font scaling when content or boundaries change
    useEffect(() => {
        const timer = window.setTimeout(() => {
            setAdjustedFontSize(fontSize || 12)
        }, 0)

        return () => window.clearTimeout(timer)
    }, [fontSize, displayText, width, height])

    useEffect(() => {
        if (!textRef.current || !isPreviewMode) {
             
            setIsOverflowing(false)
            return
        }

        const checkOverflow = () => {
            if (!textRef.current) return;
            const el = textRef.current
            // Tolerar 4px de redondeo/line-height
            const hasOverflow = (el.scrollHeight > el.clientHeight + 4) || (el.scrollWidth > el.clientWidth + 4)
            
            // Si hay desbordamiento y podemos bajar más la fuente, lo hacemos
            if (hasOverflow && adjustedFontSize > 5) {
                setAdjustedFontSize(prev => Math.max(5, prev - 0.5))
            } else {
                // Si ya no podemos bajar más o ya no desborda, actualizamos el estado visual de error
                setIsOverflowing(hasOverflow)
            }
        }

        // Igual que la exportación: con la letra sin cargar se mediría otra tipografía.
        let timer: number | undefined
        let active = true
        void document.fonts.ready.then(() => {
            if (active) timer = window.setTimeout(checkOverflow, 30)
        })
        return () => {
            active = false
            window.clearTimeout(timer)
        }
    }, [displayText, isPreviewMode, adjustedFontSize, width, height])

    const renderTextContent = () => {
        // Parse for visual bolding of SKU code if it's the exact match
        if (isPreviewMode && previewData && type === 'dynamic_text' && dataField === 'code') {
            const parts = String(displayText).split('-')
            if (parts.length > 1) {
                const lastPart = parts.pop()
                return <>{parts.join('-')}-<b>{lastPart}</b></>
            }
            return displayText
        }

        // If it's HTML (has tags), render it. Else render as plain text node
        if (typeof displayText === 'string' && (displayText.includes('<') || displayText.includes('&nbsp;'))) {
            // Because contentEditable creates <div> blocks, we might need to preserve formatting
            return <div dangerouslySetInnerHTML={{ __html: displayText }} />
        }
        return displayText
    }
    return (
        <div
            ref={textRef}
            className={`w-full h-full overflow-hidden pointer-events-none flex flex-col ${verticalAlign === 'top' ? 'justify-start' : verticalAlign === 'bottom' ? 'justify-end' : 'justify-center'} ${isOverflowing ? 'ring-2 ring-red-500 bg-red-100/50' : ''}`}
        >
            {isOverflowing && <span className="absolute -top-5 left-0 bg-red-500 text-white text-[9px] px-1 rounded shadow-sm z-50 pointer-events-none">Desbordamiento</span>}
            <div style={{ 
                textAlign, 
                width: '100%', 
                wordBreak: 'break-word', 
                whiteSpace: 'pre-wrap', 
                padding: '0 2px', 
                fontSize: isPreviewMode ? `${adjustedFontSize}pt` : undefined,
                lineHeight: lineHeight || 1.2,
                letterSpacing: letterSpacing ? `${letterSpacing}em` : undefined
            }}>
                {renderTextContent()}
            </div>
        </div>
    )
}

// Resuelve zone_home_en desde el Glosario antes de enriquecer (preview del builder)
const enrichWithZone = async (data: PreviewData | null, resolvedAssetMap: Record<string, string>): Promise<PreviewData | null> => {
    if (!data) return null
    const zoneHome = typeof data.zone_home === 'string' ? data.zone_home : null
    const zoneEn = zoneHome ? await resolveZoneHomeEnAction(zoneHome) : null
    const dataWithZone = zoneEn ? { ...data, zone_home_en: zoneEn } : data
    const enriched = enrichProductDataWithIcons(dataWithZone, resolvedAssetMap) as PreviewData
    const [labelBoxPreview] = expandLabelBoxProducts(enriched)
    return {
        ...labelBoxPreview,
        ...buildPrintRuntimePreviewValues(),
    } as PreviewData
}

function DynamicImageElement({ 
    el, 
    isPreviewMode, 
    previewData 
}: { 
    el: TemplateElement, 
    isPreviewMode: boolean, 
    previewData: PreviewData | null
}) {
    const containerRef = useRef<HTMLDivElement>(null)
    const [innerOverflow, setInnerOverflow] = useState(false)
    const [adjustedCaptionFontSize, setAdjustedCaptionFontSize] = useState(el.captionFontSize || 6.5)
    
    useEffect(() => {
        const timer = window.setTimeout(() => {
            setAdjustedCaptionFontSize(el.captionFontSize || 6.5)
        }, 0)

        return () => window.clearTimeout(timer)
    }, [el.caption, el.captionFontSize, el.width, el.height])

    useEffect(() => {
        if (!isPreviewMode || !containerRef.current) return
        const check = () => {
            const c = containerRef.current
            if (!c) return
            // Tolerancia de 4px para medir el desbordamiento
            const overflowing = (c.scrollHeight > c.clientHeight + 4) || (c.scrollWidth > c.clientWidth + 4)
            
            if (overflowing && adjustedCaptionFontSize > 4) {
                setAdjustedCaptionFontSize(prev => Math.max(4, prev - 0.5))
            } else {
                setInnerOverflow(overflowing)
            }
        }
        
        const timer = setTimeout(() => requestAnimationFrame(check), 50)
        return () => clearTimeout(timer)
    }, [el.caption, el.iconSizeMM, el.width, el.height, el.captionGapMM, isPreviewMode, adjustedCaptionFontSize])

    if (!isPreviewMode) {
        return (
            <div className="w-full h-full flex flex-col items-center justify-center gap-0.5 border-2 border-dashed border-indigo-300 bg-indigo-50/40 rounded overflow-hidden pointer-events-none">
                <ImageIcon className="h-4 w-4 text-indigo-400 shrink-0" />
                <span className="text-[8px] text-indigo-600 font-bold text-center px-1 leading-tight tracking-tight">
                    {el.dataField || 'icono'}
                </span>
            </div>
        )
    }

    const iconUrlKey = `${el.dataField}_url`
    const iconUrl = typeof previewData?.[iconUrlKey] === 'string' ? previewData[iconUrlKey] : null
    if (!iconUrl) {
        if (el.groupId) return null; // Natural collapse inside flex groups
        return <div className="w-full h-full border border-dashed border-slate-200 rounded opacity-30 pointer-events-none" />
    }

    let rawCaption = el.caption || ''
    if (previewData) {
        rawCaption = rawCaption.replace(/\{([^}]+)\}/g, (match, key) => {
            if (key === 'color' || key === 'color_name' || key === 'name_color_sap') {
                return String(previewData.color_name || '[VACÍO]').replace(/\n/g, '<br>');
            }
            if (key === 'color_code') return String(previewData.color_code || '[VACÍO]').replace(/\n/g, '<br>');
            
            const contextKey = `${el.dataField}_${key}`;
            if (previewData[contextKey] !== undefined) return String(previewData[contextKey]).replace(/\n/g, '<br>');
            if (previewData[key] !== undefined) return String(previewData[key]).replace(/\n/g, '<br>');
            // Igual que al imprimir: un icono sin leyenda propia no escribe nada.
            if (key.startsWith('caption_')) return '';
            return match;
        });
    }
    const captionHtml = rawCaption.includes('<') ? rawCaption : rawCaption.replace(/\n/g, '<br>')
    const sizePx = (el.iconSizeMM || 15) * PIXELS_PER_MM
    const gapPx = (el.captionGapMM ?? 2) * PIXELS_PER_MM
    const vAlign = el.verticalAlign === 'top' ? 'justify-start' : el.verticalAlign === 'middle' ? 'justify-center' : 'justify-end'

    return (
        <div 
            ref={containerRef}
            className={cn(
                "w-full h-full flex flex-col items-center overflow-hidden pointer-events-none p-1 relative",
                vAlign,
                innerOverflow && "ring-2 ring-red-500 bg-red-100/50"
            )}
        >
            {innerOverflow && (
                <span className="absolute -top-5 left-0 bg-red-500 text-white text-[9px] px-1 rounded shadow-sm z-50">
                    Desbordamiento
                </span>
            )}
            <div 
                className="flex items-center justify-center min-h-0 w-full"
                style={{ marginBottom: rawCaption.trim() ? `${gapPx}px` : '0px' }}
            >
                <Image
                    src={iconUrl}
                    alt={el.dataField ? String(el.dataField) : ''}
                    width={Math.round(sizePx)}
                    height={Math.round(sizePx)}
                    className="object-contain shrink-0"
                />
            </div>
            {rawCaption.trim() && (
                <div
                    style={{ 
                        width: '100%', 
                        fontSize: `${adjustedCaptionFontSize}pt`, 
                        textAlign: el.captionTextAlign || 'center',
                        wordBreak: 'break-word',
                        whiteSpace: 'pre-wrap'
                    }}
                    dangerouslySetInnerHTML={{ __html: captionHtml }}
                />
            )}
        </div>
    )
}


function CaptionEditor({ element, onChange }: { element: TemplateElement, onChange: (value: string) => void }) {
    const surfaceRef = useRef<RichTextHandle>(null)
    const base: TextFormat = {
        fontSize: element.captionFontSize || 6.5,
        fontWeight: normalizeFontWeight(element.fontWeight),
        fontStyle: element.fontStyle === 'italic' ? 'italic' : 'normal',
        underline: false,
        letterSpacing: 0,
        lineHeight: 1.5,
        textAlign: element.captionTextAlign || 'center',
    }
    const [format, setFormat] = useState<TextFormatState>({ ...base, mixedFontSize: false })
    const caption = element.caption || ''

    return (
        <div className="overflow-hidden rounded-md border border-slate-200 bg-white">
            <TextFormatBar
                format={format}
                weights={FONT_WEIGHT_OPTIONS}
                minFontSize={4}
                onFormat={(...args) => surfaceRef.current?.format(...args)}
                onClear={() => surfaceRef.current?.clearFormat()}
                className="border-b border-slate-200 bg-slate-50 p-1"
            />
            <RichTextSurface
                handleRef={surfaceRef}
                content={caption.includes('<') ? caption : caption.replace(/\n/g, '<br>')}
                base={base}
                onChange={onChange}
                onFormatChange={setFormat}
                ariaLabel="Texto debajo del icono"
                className="min-h-16 p-2"
                style={{ fontSize: `${base.fontSize}pt`, lineHeight: base.lineHeight, textAlign: base.textAlign, whiteSpace: 'pre-wrap' }}
            />
        </div>
    )
}

export function BuilderCanvas({ template, assets = [], datasetSchema: initialSchema = [] }: { template: TemplateData, assets?: AssetItem[], datasetSchema?: FieldDef[] }) {
    const initialElements = useMemo(() => parseTemplateElementsJson(template.elements_json), [template.elements_json])

    const [elements, setElements] = useState<TemplateElement[]>(initialElements)
    const [selectedIds, setSelectedIds] = useState<string[]>([])
    const [currentPage, setCurrentPage] = useState<TemplatePage>(1)
    const pageElements = useMemo(() => getPageElements(elements, currentPage), [elements, currentPage])
    // Si una plantilla ya tiene hoja 2, se puede ver aunque le cambien el tipo de documento.
    const canUseSecondPage = normalizePrintDocumentType(template.document_type) === 'tech_sheet' || getTemplatePageCount(initialElements) > 1
    const [canvasZoom, setCanvasZoom] = useState(1)
    const [guides, updateGuides] = useCanvasGuides(template.id)
    const [snapLines, setSnapLines] = useState<SnapLine[]>([])
    const [isPanelOpen, setIsPanelOpen] = useState(true)
    const [editingTextId, setEditingTextId] = useState<string | null>(null)
    const [editingFormat, setEditingFormat] = useState<TextFormatState | null>(null)
    const [contextMenu, setContextMenu] = useState<{ x: number, y: number } | null>(null)
    const richTextRef = useRef<RichTextHandle>(null)
    const elementsRef = useRef(elements)
    const [isSaving, setIsSaving] = useState(false)
    const [isModified, setIsModifiedState] = useState(false)
    const isModifiedRef = useRef(false)

    // Global settings states
    const [templateName, setTemplateName] = useState(template.name || '')
    const [dataSource, setDataSource] = useState(template.data_source || 'core_firplak')
    const [catalogScope, setCatalogScope] = useState<CatalogScope>(() => normalizeCatalogScope(template.catalog_scope))
    const isCoreCatalog = isCoreCatalogDataSource(dataSource)
    const [printTarget, setPrintTarget] = useState<PrintTarget>(normalizePrintTarget(template.print_target))
    const [mediaWidthMm, setMediaWidthMm] = useState(
        template.media_width_mm != null ? String(template.media_width_mm) : ''
    )
    const [mediaLengthMm, setMediaLengthMm] = useState(
        template.media_length_mm != null ? String(template.media_length_mm) : ''
    )
    const [mediaGapMm, setMediaGapMm] = useState(
        template.media_gap_mm != null ? String(template.media_gap_mm) : String(DEFAULT_MEDIA_GAP_MM)
    )
    const [templateFontFamily, setTemplateFontFamily] = useState<TemplateFontFamily>(
        normalizeTemplateFontFamily(template.template_font_family)
    )
    const [secondaryFontFamily, setSecondaryFontFamily] = useState(getRegisteredTemplateFont(template.secondary_font_family))
    const [datasetSchema, setDatasetSchema] = useState(initialSchema)
    const [availableDatasets, setAvailableDatasets] = useState<{ id: string, name?: string, schema_json?: unknown }[]>([])
    const [linkedDatasets, setLinkedDatasets] = useState<{ id: string, name?: string, schema_json?: unknown, is_primary?: boolean }[]>([])
    const [propertiesPanelTab, setPropertiesPanelTab] = useState<PropertiesPanelTab>('template')
    const [templateVariableFields, setTemplateVariableFields] = useState<NamingVariableField[]>([
        ...BASE_NAMING_VARIABLE_FIELDS,
        ...TEMPLATE_RESULT_VARIABLE_FIELDS,
    ])
    const [publicDocumentQrOptions, setPublicDocumentQrOptions] = useState<PublicDocumentQrOption[]>([])
    const [previewDocumentQrResult, setPreviewDocumentQrResult] = useState<{
        key: string
        urls: Record<string, string | null>
    }>({ key: '', urls: {} })

    const [brandScope, setBrandScope] = useState<TemplateBrandScope>(
        template?.brand_scope === 'private_label' ? 'private_label' : 'firplak'
    )
    const [privateLabelClientName, setPrivateLabelClientName] = useState<string>(
        template?.private_label_client_name ? String(template.private_label_client_name) : ''
    )
    const [availableClients, setAvailableClients] = useState<{ id?: string | number, name: string }[]>([])

    const thermalLayout = useMemo(() => {
        if (printTarget !== PRINT_TARGET_3NSTAR) return null
        return resolveThermalPrintLayout({
            designWidthMm: template.width_mm,
            designHeightMm: template.height_mm,
            mediaWidthMm,
            mediaLengthMm,
            mediaGapMm,
        })
    }, [mediaGapMm, mediaLengthMm, mediaWidthMm, printTarget, template.height_mm, template.width_mm])

    // Nota: la sincronización de datasets ↔ plantillas se gestiona desde `/datasets`.

    const setIsModified = useCallback((val: boolean) => {
        isModifiedRef.current = val
        setIsModifiedState(val)
    }, [])

    // Unsaved Changes Interception State
    const [showExitDialog, setShowExitDialog] = useState(false)
    const [pendingHref, setPendingHref] = useState<string | null>(null)
    const [exportFormats, setExportFormats] = useState<string[]>(
        template.export_formats ? template.export_formats.split(',') : ['pdf', 'jpg']
    )
    const [exportFilenameFormat, setExportFilenameFormat] = useState<string>(
        template.export_filename_format ?? (
            isCoreCatalog
                ? '{sku_base}_{final_name_es}'
                : getExternalDatasetDefaultExportFilenameFormat({ columns: initialSchema }) ?? ''
        )
    )

    // History Stack for Undo / Redo
    const [history, setHistory] = useState<{ entries: TemplateElement[][], index: number }>({ entries: [initialElements], index: 0 })
    const lastCommitRef = useRef({ key: '', time: 0 })
    const canUndo = history.index > 0
    const canRedo = history.index < history.entries.length - 1

    // Dragging State
    const [isDragging, setIsDragging] = useState(false)
    const [dragStart, setDragStart] = useState<{ mouseX: number, mouseY: number, origins: Map<string, ElementBox>, referenceCandidate: string | null } | null>(null)
    /** Elemento que no se mueve al alinear; se elige con un clic dentro de la selección. */
    const [referenceId, setReferenceId] = useState<string | null>(null)
    const [pointedId, setPointedId] = useState<string | null>(null)
    const marqueeRef = useRef<HTMLDivElement>(null)

    // Resizing State
    const [isResizing, setIsResizing] = useState(false)
    const [resizeHandle, setResizeHandle] = useState<string | null>(null)
    const [resizeStartRect, setResizeStartRect] = useState<{ x: number, y: number, w: number, h: number } | null>(null)
    const [resizeStartMouse, setResizeStartMouse] = useState<{ x: number, y: number } | null>(null)
    const [resizingElementId, setResizingElementId] = useState<string | null>(null)

    const [isPreviewMode, setIsPreviewMode] = useState(false)
    const [isLoadingRandom, setIsLoadingRandom] = useState(false)
    const [previewData, setPreviewData] = useState<PreviewData | null>(null)
    /** Solo se muestra la última vista previa pedida, aunque otra anterior tarde más en llegar. */
    const previewRequestRef = useRef(0)
    const [previewSearchQuery, setPreviewSearchQuery] = useState('')
    const [previewSearchResults, setPreviewSearchResults] = useState<TemplatePreviewTargetOption[]>([])
    const [isSearchingPreview, setIsSearchingPreview] = useState(false)
    const [isLoadingSelectedPreview, setIsLoadingSelectedPreview] = useState(false)
    const [isValidating, setIsValidating] = useState(false)
    const [validationResult, setValidationResult] = useState<{ success: boolean, error?: string, count?: number } | null>(null)
    const assetMap = React.useMemo(() => {
        const map: Record<string, string> = {}
        assets.forEach(a => {
            if (a.name && a.file_path) map[a.name] = a.file_path
        })
        return map
    }, [assets])

    const enrichedData = React.useMemo<PreviewData | null>(() => {
        if (!previewData) return null
        // La mezcla ya trae cada icono resuelto desde su propio producto.
        if (previewData[COMPOSITE_PREVIEW_KEY]) return previewData
        return enrichProductDataWithIcons(previewData, assetMap) as PreviewData
    }, [previewData, assetMap])

    const getPreviewScopeArgs = useCallback(() => ({
        brandScope: isCoreCatalog ? brandScope : 'firplak' as TemplateBrandScope,
        privateLabelClientName:
            isCoreCatalog && brandScope === 'private_label'
                ? String(privateLabelClientName || '').trim()
                : null,
    }), [brandScope, isCoreCatalog, privateLabelClientName])

    const effectivePreviewSource = useMemo(() => {
        if (dataSource === 'custom_datasets' && linkedDatasets.length > 0) {
            return linkedDatasets.find((dataset) => dataset.is_primary === true)?.id ?? linkedDatasets[0].id
        }
        return dataSource
    }, [dataSource, linkedDatasets])

    const previewSource = useMemo<TemplatePreviewSource>(() => (
        isCoreCatalog
            ? { scope: catalogScope, ...getPreviewScopeArgs() }
            : { datasetId: effectivePreviewSource }
    ), [catalogScope, effectivePreviewSource, getPreviewScopeArgs, isCoreCatalog])

    const loadLongestPreview = useCallback(async (): Promise<PreviewData | null> => {
        const { fields, iconFields } = getPreviewFields(elementsRef.current)
        const preview = await getTemplateLongestPreview(String(template.id), previewSource, fields, iconFields)
        if (!preview) return null
        const resolvedAssets = await resolveAssetsAction([])
        const base = await enrichWithZone(preview.base as PreviewData, resolvedAssets)
        return base && composeLongestPreview(base, preview, resolvedAssets) as PreviewData
    }, [previewSource, template.id])

    // La vista previa siempre abre con las variables más largas.
    useEffect(() => {
        if (!isPreviewMode) return

        const request = ++previewRequestRef.current
        let cancelled = false
        const isCurrent = () => !cancelled && request === previewRequestRef.current

        const refreshPreview = async () => {
            if (effectivePreviewSource === 'custom_datasets' || !effectivePreviewSource) return
            try {
                const data = await loadLongestPreview()
                if (isCurrent()) setPreviewData(data)
            } catch {
                if (isCurrent()) toast.error('No se pudieron cargar las variables más largas.')
            }
        }

        void refreshPreview()

        return () => {
            cancelled = true
        }
    }, [effectivePreviewSource, isPreviewMode, loadLongestPreview])

    useEffect(() => {
        const query = previewSearchQuery.trim()
        if (!isPreviewMode || !isCoreCatalog || query.length < 1) {
            return
        }

        let cancelled = false
        const timeoutId = window.setTimeout(() => {
            const { brandScope: previewBrandScope, privateLabelClientName: previewClientName } = getPreviewScopeArgs()
            searchTemplatePreviewTargets(catalogScope, query, previewBrandScope, previewClientName)
                .then((results) => {
                    if (!cancelled) setPreviewSearchResults(results)
                })
                .catch(() => {
                    if (!cancelled) setPreviewSearchResults([])
                })
                .finally(() => {
                    if (!cancelled) setIsSearchingPreview(false)
                })
        }, 250)

        return () => {
            cancelled = true
            window.clearTimeout(timeoutId)
        }
    }, [catalogScope, getPreviewScopeArgs, isCoreCatalog, isPreviewMode, previewSearchQuery])

    // Fetch datasets info (solo necesario para legacy selector/compat)
    useEffect(() => {
        getDatasetsAction().then(res => setAvailableDatasets(res))
    }, [])

    useEffect(() => {
        if (!isCoreCatalog) return

        let cancelled = false
        const productType = typeof previewData?.product_type === 'string' ? previewData.product_type : ''

        getNamingVariableCatalogAction(productType)
            .then(fields => {
                if (cancelled) return
                const merged = new Map<string, NamingVariableField>()
                for (const field of [...BASE_NAMING_VARIABLE_FIELDS, ...fields, ...TEMPLATE_RESULT_VARIABLE_FIELDS]) {
                    if (!field.field || merged.has(field.field)) continue
                    merged.set(field.field, field)
                }
                setTemplateVariableFields(Array.from(merged.values()))
            })
            .catch(() => {
                if (!cancelled) {
                    setTemplateVariableFields([...BASE_NAMING_VARIABLE_FIELDS, ...TEMPLATE_RESULT_VARIABLE_FIELDS])
                }
            })

        return () => {
            cancelled = true
        }
    }, [isCoreCatalog, previewData?.product_type])

    const refreshLinkedDatasets = useCallback(async () => {
        const tid = String(template.id || '').trim()
        if (!tid || dataSource !== 'custom_datasets') {
            setLinkedDatasets([])
            setDatasetSchema([])
            return
        }
        try {
            const rows = await getTemplateLinkedDatasetsAction(tid)
            setLinkedDatasets(Array.isArray(rows) ? rows : [])

            if (Array.isArray(rows)) {
                const primaryDataset = rows.find((dataset) => dataset.is_primary === true)
                setDatasetSchema(primaryDataset ? buildFieldDefsFromSchema(parseMaybeJson(primaryDataset.schema_json)) : [])
            }
        } catch {
            setLinkedDatasets([])
            setDatasetSchema([])
        }
    }, [dataSource, template.id])

    useEffect(() => {
        const timer = window.setTimeout(() => {
            void refreshLinkedDatasets()
        }, 0)

        return () => window.clearTimeout(timer)
    }, [refreshLinkedDatasets])

    // Fetch clients for private label templates
    useEffect(() => {
        getClientsAction()
            .then((res) => setAvailableClients(Array.isArray(res) ? res : []))
            .catch(() => setAvailableClients([]))
    }, [])

    useEffect(() => {
        getPublicDocumentQrOptionsAction()
            .then((res) => setPublicDocumentQrOptions(Array.isArray(res) ? res as PublicDocumentQrOption[] : []))
            .catch(() => setPublicDocumentQrOptions([]))
    }, [])

    const previewDocumentQrSlots = React.useMemo(() => {
        if (!isPreviewMode || !previewData) return []
        return collectRelatedDocumentQrSlots(elements)
    }, [elements, isPreviewMode, previewData])

    const previewDocumentQrKey = React.useMemo(() => {
        if (!isPreviewMode || !previewData || previewDocumentQrSlots.length === 0) return ''
        const productKey = String(previewData.id || previewData.code || 'preview')
        return `${productKey}:${previewDocumentQrSlots.join('|')}`
    }, [isPreviewMode, previewData, previewDocumentQrSlots])

    const previewDocumentQrUrls = previewDocumentQrResult.key === previewDocumentQrKey
        ? previewDocumentQrResult.urls
        : {}

    useEffect(() => {
        if (!previewDocumentQrKey || !previewData || previewDocumentQrSlots.length === 0) return

        let cancelled = false
        resolvePublicDocumentUrlsForProductAction(previewData, previewDocumentQrSlots)
            .then((urls) => {
                if (!cancelled) setPreviewDocumentQrResult({ key: previewDocumentQrKey, urls })
            })
            .catch(() => {
                if (!cancelled) setPreviewDocumentQrResult({ key: previewDocumentQrKey, urls: {} })
            })

        return () => {
            cancelled = true
        }
    }, [previewData, previewDocumentQrKey, previewDocumentQrSlots])

    const handleDataSourceChange = (newSource: string) => {
        setDataSource(newSource)
        setIsModified(true)
        const nextIsCoreCatalog = isCoreCatalogDataSource(newSource)
        if (nextIsCoreCatalog) setCatalogScope('sku')

        // Brand scoping only applies to Firplak Core.
        if (!nextIsCoreCatalog) {
            setBrandScope('firplak')
            setPrivateLabelClientName('')
        }
        
        // Update schema locally
        if (nextIsCoreCatalog) {
            setDatasetSchema([])
        } else if (newSource === 'custom_datasets') {
            // Generic datasets: schema depends on the associated datasets, so we don't assume a single schema here.
            setDatasetSchema([])
        } else {
            const ds = availableDatasets.find(d => d.id === newSource)
            if (ds && ds.schema_json) {
                const raw = parseMaybeJson(ds.schema_json)
                if (Array.isArray(raw)) {
                    setDatasetSchema(buildFieldDefsFromSchema(raw))
                } else if (raw && typeof raw === 'object') {
                    const codeField = getSchemaCodeField(raw)

                    if (getSchemaColumns(raw).length > 0) {
                        setDatasetSchema(buildFieldDefsFromSchema(raw, codeField))
                    } else {
                        setDatasetSchema(getSelectedSchemaColumns(raw).map((col) => ({
                            key: col,
                            label: col.replace(/_/g, ' '),
                            original: col,
                            is_identifier: codeField ? col === codeField : false
                        })))
                    }
                }
            }
        }

        // La vista previa, si está abierta, se vuelve a cargar con la fuente nueva.
        setPreviewData(null)
    }

    // Determinar si es fuente externa o core Firplak
    const isExternalDataSource = Boolean(dataSource) && !isCoreCatalog
    const requiredVarsForTemplate = React.useMemo(() => extractTemplateVariables(JSON.stringify(elements)), [elements])
    const scopedTemplateVariableFields = React.useMemo(
        () => isCoreCatalog
            ? filterNamingVariableFieldsForCatalogScope(templateVariableFields, catalogScope)
            : templateVariableFields,
        [catalogScope, isCoreCatalog, templateVariableFields],
    )
    const coreVariableSources = React.useMemo(() => new Map<string, NamingVariableSource>(
        templateVariableFields.map((field) => [field.field.trim().toLowerCase(), field.source]),
    ), [templateVariableFields])
    const scopeValidationIssues = React.useMemo(() => {
        if (!isCoreCatalog) return []
        return validateTemplateScopeBindings(
            catalogScope,
            extractTemplateScopeBindings(elements, exportFilenameFormat),
            coreVariableSources,
        )
    }, [catalogScope, coreVariableSources, elements, exportFilenameFormat, isCoreCatalog])
    const templateVariableGroups = React.useMemo(
        () => buildTemplateVariableGroups(scopedTemplateVariableFields, catalogScope),
        [catalogScope, scopedTemplateVariableFields]
    )
    const documentSlotOptions = React.useMemo(() => {
        const bySlot = new Map<string, PublicDocumentQrOption>()
        for (const option of publicDocumentQrOptions) {
            if (!option.documentSlot || bySlot.has(option.documentSlot)) continue
            bySlot.set(option.documentSlot, option)
        }
        return Array.from(bySlot.values())
    }, [publicDocumentQrOptions])

    const isSchemaSyncedToTemplate = useCallback((schema_json: unknown) => {
        try {
            const keys = buildSchemaKeySet(parseMaybeJson(schema_json))

            for (const v of requiredVarsForTemplate) {
                if (!keys.has(v)) return false
            }
            return true
        } catch {
            return false
        }
    }, [requiredVarsForTemplate])

    const canvasRef = useRef<HTMLDivElement>(null)
    const workbenchRef = useRef<HTMLDivElement>(null)

    // Layout configuration
    const CANVAS_WIDTH = template.width_mm * PIXELS_PER_MM
    const CANVAS_HEIGHT = template.height_mm * PIXELS_PER_MM
    const scaledCanvasWidth = CANVAS_WIDTH * canvasZoom
    const scaledCanvasHeight = CANVAS_HEIGHT * canvasZoom
    const printSafeMarginPx = guides.marginMm * PIXELS_PER_MM
    const zoomPercent = Math.round(canvasZoom * 100)
    const canZoomOut = canvasZoom > MIN_CANVAS_ZOOM
    const canZoomIn = canvasZoom < MAX_CANVAS_ZOOM

    const updateCanvasZoom = useCallback((nextZoom: number) => {
        setCanvasZoom(Math.min(MAX_CANVAS_ZOOM, Math.max(MIN_CANVAS_ZOOM, nextZoom)))
    }, [])

    const zoomCanvasBy = useCallback((delta: number) => {
        setCanvasZoom(prev => Math.min(MAX_CANVAS_ZOOM, Math.max(MIN_CANVAS_ZOOM, prev + delta)))
    }, [])

    const fitCanvasToWorkbench = useCallback(() => {
        const workbench = workbenchRef.current
        if (!workbench || CANVAS_WIDTH <= 0 || CANVAS_HEIGHT <= 0) return

        const availableWidth = Math.max(workbench.clientWidth - WORKBENCH_PADDING_PX * 2, 1)
        const availableHeight = Math.max(workbench.clientHeight - WORKBENCH_PADDING_PX * 2, 1)
        updateCanvasZoom(Math.min(availableWidth / CANVAS_WIDTH, availableHeight / CANVAS_HEIGHT))
    }, [CANVAS_HEIGHT, CANVAS_WIDTH, updateCanvasZoom])

    // Warn before leaving if unsaved changes exist
    useEffect(() => {
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            if (isModifiedRef.current) {
                e.preventDefault()
                e.returnValue = ''
            }
        }
        
        const handleAnchorClick = (e: globalThis.MouseEvent) => {
            if (!isModified) return;
            const target = e.target as HTMLElement;
            const a = target.closest('a');
            if (a && a.href && a.target !== '_blank' && !a.href.startsWith('javascript:')) {
                const currentUrl = new URL(window.location.href);
                const targetUrl = new URL(a.href);
                // Intercept only if it's pointing to a different path
                if (currentUrl.pathname !== targetUrl.pathname) {
                    e.preventDefault();
                    setPendingHref(a.href);
                    setShowExitDialog(true);
                }
            }
        }

        window.addEventListener('beforeunload', handleBeforeUnload)
        document.addEventListener('click', handleAnchorClick, { capture: true })
        
        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload)
            document.removeEventListener('click', handleAnchorClick, { capture: true })
        }
    }, [isModified])

    const handleExitWithoutSaving = () => {
        setShowExitDialog(false);
        setIsModified(false); 
        isModifiedRef.current = false; // Synchronous bypass
        if (pendingHref) {
            window.location.assign(pendingHref)
        }
    };

    const handleExitAndSave = async () => {
        await handleSave();
        setShowExitDialog(false);
        isModifiedRef.current = false; // Synchronous bypass
        if (pendingHref) {
            window.location.assign(pendingHref)
        }
    };

    // Undo / Redo Logic
    useLayoutEffect(() => {
        elementsRef.current = elements
    }, [elements])

    /** Guarda un paso para deshacer. Los cambios seguidos con la misma clave cuentan como uno. */
    const commitHistory = useCallback((newElements: TemplateElement[], groupKey = '') => {
        const now = Date.now()
        const last = lastCommitRef.current
        const continuesLast = groupKey !== '' && groupKey === last.key && now - last.time < HISTORY_GROUP_MS
        lastCommitRef.current = { key: groupKey, time: now }
        elementsRef.current = newElements
        setElements(newElements)
        setIsModified(true)
        setHistory(prev => {
            const replacesLast = continuesLast && prev.index > 0
            const kept = prev.entries.slice(0, replacesLast ? prev.index : prev.index + 1)
            const entries = [...kept, newElements].slice(-MAX_HISTORY)
            return { entries, index: entries.length - 1 }
        })
    }, [setIsModified])

    const goToHistory = useCallback((index: number) => {
        const target = history.entries[index]
        if (!target) return
        lastCommitRef.current = { key: '', time: 0 }
        setHistory(prev => ({ ...prev, index }))
        setElements(target)
        setIsModified(true)
        setSelectedIds([])
    }, [history, setIsModified])

    const undo = useCallback(() => goToHistory(history.index - 1), [goToHistory, history.index])
    const redo = useCallback(() => goToHistory(history.index + 1), [goToHistory, history.index])

    const updateSelectedElements = useCallback((updates: Partial<TemplateElement>) => {
        commitHistory(
            elementsRef.current.map(el => selectedIds.includes(el.id) ? { ...el, ...updates } : el),
            `${Object.keys(updates).join()}:${selectedIds.join()}`,
        )
    }, [selectedIds, commitHistory])

    const removeSelectedElements = useCallback(() => {
        const remaining = removeElements(elementsRef.current, selectedIds)
        if (remaining.length === elementsRef.current.length) {
            toast('El elemento está bloqueado. Desbloquéalo para eliminarlo.')
            return
        }
        commitHistory(remaining)
        setSelectedIds([])
    }, [selectedIds, commitHistory])

    const insertCopies = useCallback((source: TemplateElement[]) => {
        const copies = cloneElements(source, 10, () => crypto.randomUUID()).map(el => placeOnPage({ ...el, locked: undefined }, currentPage))
        commitHistory([...elementsRef.current, ...copies])
        setSelectedIds(copies.filter(el => !el.groupId).map(el => el.id))
    }, [commitHistory, currentPage])

    const duplicateSelectedElements = useCallback(() => {
        if (selectedIds.length === 0) return
        insertCopies(collectForCopy(elementsRef.current, selectedIds))
    }, [selectedIds, insertCopies])

    const copySelectedElements = useCallback(() => {
        sessionStorage.setItem('template_clipboard', JSON.stringify(collectForCopy(elementsRef.current, selectedIds)))
        toast('Elementos copiados')
    }, [selectedIds])

    const pasteElements = useCallback(() => {
        const stored = sessionStorage.getItem('template_clipboard')
        if (!stored) return
        try {
            insertCopies(JSON.parse(stored) as TemplateElement[])
            toast('Elementos pegados')
        } catch (error) {
            console.error(error)
        }
    }, [insertCopies])

    const moveSelectedLayers = useCallback((move: LayerMove, ids: string[] = selectedIds) => {
        commitHistory(updatePageElements(elementsRef.current, currentPage, onPage => moveLayers(onPage, ids, move)))
    }, [selectedIds, commitHistory, currentPage])

    const toggleLock = useCallback((ids: string[]) => {
        const lock = elementsRef.current.some(el => ids.includes(el.id) && !el.locked)
        commitHistory(elementsRef.current.map(el => ids.includes(el.id) ? { ...el, locked: lock || undefined } : el))
    }, [commitHistory])

    const toggleLayoutGroup = useCallback((group: boolean) => {
        commitHistory(setLayoutGroup(elementsRef.current, selectedIds, group ? crypto.randomUUID() : undefined))
    }, [selectedIds, commitHistory])

    const startTextEditing = useCallback((id: string) => {
        setSelectedIds([id])
        setEditingFormat(null)
        setEditingTextId(id)
    }, [])

    const updateEditingText = useCallback((content: string) => {
        setElements(prev => prev.map(el => el.id === editingTextId ? { ...el, content } : el))
        setIsModified(true)
    }, [editingTextId, setIsModified])

    /** Toda una sesión de escritura queda como un solo paso para deshacer. */
    const finishTextEditing = useCallback(() => {
        const before = history.entries[history.index].find(el => el.id === editingTextId)
        const after = elementsRef.current.find(el => el.id === editingTextId)
        setEditingTextId(null)
        setEditingFormat(null)
        if (after && before?.content !== after.content) commitHistory(elementsRef.current)
    }, [commitHistory, editingTextId, history])

    useEffect(() => {
        if (!editingTextId) return
        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target as HTMLElement
            if (richTextRef.current?.contains(target) || target.closest('[data-text-tools]')) return
            finishTextEditing()
        }
        document.addEventListener('pointerdown', handlePointerDown, true)
        return () => document.removeEventListener('pointerdown', handlePointerDown, true)
    }, [editingTextId, finishTextEditing])

    const applyTextFormat: ApplyFormat = (prop, update, options) => {
        if (editingTextId) {
            richTextRef.current?.format(prop, update, options)
            return
        }
        commitHistory(
            elementsRef.current.map(el => selectedIds.includes(el.id) && isTextElement(el) ? formatTextElement(el, prop, update as never) : el),
            `text-${prop}:${selectedIds.join()}`,
        )
    }

    const clearTextFormat = () => {
        if (editingTextId) {
            richTextRef.current?.clearFormat()
            return
        }
        commitHistory(elementsRef.current.map(el => selectedIds.includes(el.id) && isTextElement(el) ? clearTextElementFormat(el) : el))
    }

    /** Fila automática: la exportación acomoda los iconos y cierra el espacio de los que no aplican. */
    const groupElements = useCallback(() => {
        const selectedEls = elements.filter(el => selectedIds.includes(el.id) && (el.type === 'image' || el.type === 'dynamic_image'));
        if (selectedEls.length < 2) {
            toast('Selecciona al menos 2 iconos/imágenes válidas para agrupar');
            return;
        }

        const newId = crypto.randomUUID();
        const newGroup = placeOnPage<TemplateElement>({
            id: newId,
            type: 'icon_group',
            ...getBounds(selectedEls),
            groupGapMM: 2,
            groupAlign: 'flex-start',
            groupWrap: false
        }, currentPage);
        const rowIds = new Set(selectedEls.map(el => el.id));
        const newElements = elements.map(el => rowIds.has(el.id) ? { ...el, groupId: newId, layoutGroupId: undefined } : el);

        commitHistory([...newElements, newGroup]);
        setSelectedIds([newId]);
        toast('Elementos agrupados como fila condicional');
    }, [elements, selectedIds, commitHistory, currentPage]);

    const ungroupElements = useCallback(() => {
        if (selectedIds.length !== 1) return;
        const groupEl = elements.find(el => el.id === selectedIds[0] && el.type === 'icon_group');
        if (!groupEl) return;

        const newElements = elements.filter(el => el.id !== groupEl.id).map(el => {
            if (el.groupId === groupEl.id) {
                const { groupId, ...rest } = el;
                void groupId;
                return rest;
            }
            return el;
        });

        commitHistory(newElements);
        setSelectedIds([]);
        toast('Grupo separado correctamente');
    }, [elements, selectedIds, commitHistory]);

    // Keyboard shortcuts
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (editingTextId) return
            const activeTag = document.activeElement?.tagName || '';
            const isInput = ['INPUT', 'SELECT', 'TEXTAREA'].includes(activeTag);
            const isEditable = (document.activeElement as HTMLElement)?.isContentEditable;
            const isTyping = isInput || isEditable;

            const key = e.key.toLowerCase();

            // Undo: Ctrl+Z
            if (e.ctrlKey && !e.shiftKey && key === 'z') {
                if (!isTyping) {
                    e.preventDefault()
                    undo()
                }
            }
            // Redo: Ctrl+Y or Ctrl+Shift+Z
            if ((e.ctrlKey && key === 'y') || (e.ctrlKey && e.shiftKey && key === 'z')) {
                if (!isTyping) {
                    e.preventDefault()
                    redo()
                }
            }

            // Duplicate: Ctrl+D
            if (e.ctrlKey && key === 'd') {
                if (!isTyping && selectedIds.length > 0) {
                    e.preventDefault()
                    duplicateSelectedElements()
                }
            }

            // Delete key
            if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length > 0) {
                if (!isTyping) {
                    e.preventDefault()
                    removeSelectedElements()
                }
            }

            if (e.ctrlKey && key === 'c' && !isTyping && selectedIds.length > 0) copySelectedElements()
            if (e.ctrlKey && key === 'v' && !isTyping && sessionStorage.getItem('template_clipboard')) {
                e.preventDefault()
                pasteElements()
            }

            // Agrupar: Ctrl+G, desagrupar: Ctrl+Shift+G
            if (e.ctrlKey && key === 'g' && !isTyping && selectedIds.length > 0) {
                e.preventDefault()
                if (e.shiftKey) toggleLayoutGroup(false)
                else if (selectedIds.length > 1) toggleLayoutGroup(true)
            }

            // Enter: escribir en el texto seleccionado
            if (e.key === 'Enter' && !isTyping && activeTag !== 'BUTTON' && selectedIds.length === 1) {
                const selected = elements.find(el => el.id === selectedIds[0])
                if (selected?.type === 'text' && !selected.locked) {
                    e.preventDefault()
                    startTextEditing(selected.id)
                }
            }

            // Move with Arrows
            if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key) && selectedIds.length > 0) {
                if (!isTyping) {
                    e.preventDefault()
                    const step = e.shiftKey ? 20 : 4 // 5mm vs 1mm
                    const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0
                    const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0
                    
                    commitHistory(
                        elements.map(el => selectedIds.includes(el.id) && !el.locked ? { ...el, x: el.x + dx, y: el.y + dy } : el),
                        `nudge:${selectedIds.join()}`,
                    )
                }
            }
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [undo, redo, selectedIds, elements, commitHistory, removeSelectedElements, duplicateSelectedElements, copySelectedElements, pasteElements, toggleLayoutGroup, startTextEditing, editingTextId])

    const handleSave = async () => {
        if (isCoreCatalog && scopeValidationIssues.length > 0) {
            setPropertiesPanelTab('template')
            toast.error(`Corrige las variables incompatibles con ${getCatalogScopeLabel(catalogScope)} antes de guardar.`)
            return
        }

        if (isCoreCatalog && brandScope === 'private_label') {
            const plc = String(privateLabelClientName || '').trim()
            if (!plc) {
                toast.error('Selecciona un cliente para "Marca Propia" antes de guardar.')
                return
            }
        }

        if (printTarget === PRINT_TARGET_3NSTAR && (!thermalLayout || !thermalLayout.ok)) {
            toast.error(thermalLayout?.message || 'Configura el tamano fisico de la etiqueta.')
            return
        }

        setIsSaving(true)
        const res = await updateTemplate(template.id, {
            name: templateName,
            data_source: dataSource,
            catalog_scope: isCoreCatalog ? catalogScope : null,
            template_font_family: templateFontFamily,
            secondary_font_family: secondaryFontFamily ?? null,
            elements_json: JSON.stringify(elements.map(el => el.textFontFamily ? { ...el, textFontFamily: secondaryFontFamily } : el)),
            export_formats: exportFormats.join(','),
            export_filename_format: exportFilenameFormat,
            print_target: printTarget,
            media_width_mm: printTarget === PRINT_TARGET_3NSTAR ? Number(mediaWidthMm) : null,
            media_length_mm: printTarget === PRINT_TARGET_3NSTAR ? Number(mediaLengthMm) : null,
            media_gap_mm: printTarget === PRINT_TARGET_3NSTAR ? Number(mediaGapMm) : DEFAULT_MEDIA_GAP_MM,
            brand_scope: isCoreCatalog ? brandScope : 'firplak',
            private_label_client_name:
                isCoreCatalog && brandScope === 'private_label'
                    ? String(privateLabelClientName || '').trim() || null
                    : null,
        })
        setIsSaving(false)

        if (res.success) {
            toast.success("Plantilla guardada correctamente")
            setIsModified(false)
        } else {
            toast.error("Error al guardar: " + res.error)
        }
    }

    const showPage = (page: TemplatePage) => {
        setSelectedIds([])
        setReferenceId(null)
        setCurrentPage(page)
    }

    const handleTogglePreview = () => setIsPreviewMode(!isPreviewMode)

    const handleRandomPreview = async () => {
        previewRequestRef.current++
        setIsLoadingRandom(true)
        try {
            // Exclude the active entity when the preview operates on the catalog Core.
            const currentTargetId = typeof previewData?.catalog_target_id === 'string'
                ? previewData.catalog_target_id
                : undefined
            const currentCode = typeof previewData?.code === 'string' ? previewData.code : undefined
            const { brandScope: previewBrandScope, privateLabelClientName: previewClientName } = getPreviewScopeArgs()
            const data = isCoreCatalog
                ? await getRandomTemplatePreviewTarget(catalogScope, currentTargetId, previewBrandScope, previewClientName)
                : await getRandomPreviewProduct(currentCode, effectivePreviewSource, previewBrandScope, previewClientName)
            if (data) {
                const assetMap = await resolveAssetsAction([])
                setPreviewData(await enrichWithZone(data, assetMap))
                if (!isPreviewMode) setIsPreviewMode(true)
            } else {
                toast('No se encontraron más productos')
            }
        } finally {
            setIsLoadingRandom(false)
        }
    }

    const handleLongestPreview = async () => {
        const request = ++previewRequestRef.current
        setIsLoadingRandom(true)
        try {
            const data = await loadLongestPreview()
            if (request !== previewRequestRef.current) return
            if (data) setPreviewData(data)
            else toast('No se encontraron productos para esta plantilla')
        } catch {
            toast.error('No se pudieron cargar las variables más largas.')
        } finally {
            setIsLoadingRandom(false)
        }
    }

    const handleSelectPreviewTarget = async (target: TemplatePreviewTargetOption) => {
        previewRequestRef.current++
        setIsLoadingSelectedPreview(true)
        try {
            const { brandScope: previewBrandScope, privateLabelClientName: previewClientName } = getPreviewScopeArgs()
            const data = await getTemplatePreviewTarget(
                { scope: target.scope, id: target.id },
                previewBrandScope,
                previewClientName,
            )
            if (!data) {
                toast.error('La entidad seleccionada ya no está disponible para esta plantilla.')
                return
            }

            const resolvedAssets = await resolveAssetsAction([])
            setPreviewData(await enrichWithZone(data, resolvedAssets))
            setPreviewSearchQuery('')
            setPreviewSearchResults([])
        } finally {
            setIsLoadingSelectedPreview(false)
        }
    }

    const addElement = (type: TemplateElementType) => {
        const newEl: TemplateElement = {
            id: crypto.randomUUID(),
            type,
            x: 20,
            y: 20,
            width: type === 'barcode' ? 120 : (type === 'document_qr' ? 76 : (type === 'dashed_line' ? CANVAS_WIDTH - 40 : 100)),
            height: type === 'barcode' ? 40 : (type === 'document_qr' ? 76 : (type === 'dashed_line' ? 2 : 30)),
            content: type === 'text' ? 'Texto Nuevo' : undefined,
            dataField: isCoreCatalog
                ? getDefaultDataFieldForScope(type, catalogScope)
                : (type === 'dynamic_text' ? 'final_name_es' : undefined),
            fontSize: 10, // Default 10 pt
            fontWeight: 'normal',
            fontStyle: 'normal',
            textAlign: 'left',
            verticalAlign: 'middle',
            fontFamily: templateFontFamily,
            borderStyle: type === 'dashed_line' ? 'dashed' : 'solid',
            borderWidth: type === 'dashed_line' ? 2 : type === 'rectangle' ? 1 : 0,
            lineOrientation: type === 'dashed_line' ? 'horizontal' : undefined,
            required: false,
            backgroundColor: type === 'rectangle' ? '#000000' : type === 'barcode' || type === 'document_qr' ? 'transparent' : undefined,
            fillEnabled: type === 'rectangle' ? true : undefined,
            outlineEnabled: type === 'rectangle' ? false : undefined,
            outlineColor: type === 'rectangle' ? '#000000' : undefined,
            barcodeFormat: type === 'barcode' ? 'ean13' : undefined,
            barcodeXDimensionMm: type === 'barcode' ? 0.33 : undefined,
            barcodeBarHeightMm: type === 'barcode' ? 20 : undefined,
            barcodeQuietZoneX: type === 'barcode' ? 10 : undefined,
        }

        if (type === 'image') {
            newEl.content = 'Logo Firplak general'
            newEl.width = 150
            newEl.height = 50
        }

        if (type === 'dynamic_image') {
            newEl.dataField = isCoreCatalog
                ? getDefaultDataFieldForScope(type, catalogScope)
                : 'icon_rh'
            newEl.caption = 'Resistente a la humedad\nMoisture resistance'
            newEl.width = 44    // ~11 mm
            newEl.height = 52   // ~13 mm — enough for icon + two-line caption
            newEl.captionFontSize = 6.5
            newEl.captionTextAlign = 'center'
        }

        if (type === 'barcode') {
            // Make the element render immediately with the default preview product.
            newEl.dataField = isCoreCatalog
                ? getDefaultDataFieldForScope(type, catalogScope)
                : 'barcode_text'
            newEl.barcodeOrientation = 'horizontal'
        }

        if (type === 'document_qr') {
            newEl.documentQrMode = 'related'
            newEl.documentSlot = documentSlotOptions[0]?.documentSlot || 'manual_instalacion'
            newEl.publicSlug = publicDocumentQrOptions[0]?.publicSlug || null
        }

        const placed = placeOnPage(newEl, currentPage)
        commitHistory(type === 'rectangle' ? [placed, ...elements] : [...elements, placed])
        if (type === 'text') startTextEditing(newEl.id)
        else setSelectedIds([newEl.id])
    }

    const alignSelection = (alignment: Alignment) => {
        commitHistory(alignElements(elements, selectedIds, alignment, activeReferenceId))
    }

    const alignWorkspace = (alignment: 'center_h' | 'center_v') => {
        if (selectedIds.length !== 1) return
        const el = elements.find(e => e.id === selectedIds[0])
        if (!el || el.locked) return

        const newElements = elements.map(e => {
            if (e.id === el.id) {
                if (alignment === 'center_h') {
                    return { ...e, x: Math.round((CANVAS_WIDTH / 2) - (e.width / 2)) }
                } else if (alignment === 'center_v') {
                    return { ...e, y: Math.round((CANVAS_HEIGHT / 2) - (e.height / 2)) }
                }
            }
            return e
        })
        commitHistory(newElements)
    }

    const distributeSelection = (axis: 'x' | 'y') => {
        commitHistory(distributeElements(elements, selectedIds, axis))
    }

    /** Dibuja el recuadro directo en pantalla: el lienzo no se vuelve a calcular mientras se arrastra. */
    const startMarquee = (e: MouseEvent, keptIds: string[]) => {
        const canvas = canvasRef.current
        const marquee = marqueeRef.current
        if (e.button !== 0 || !canvas || !marquee) return
        const toSheet = (event: { clientX: number; clientY: number }) => {
            const rect = canvas.getBoundingClientRect()
            return { x: (event.clientX - rect.left) / canvasZoom, y: (event.clientY - rect.top) / canvasZoom }
        }
        const start = toSheet(e)
        let area: ElementBox | null = null

        const handleMove = (event: globalThis.MouseEvent) => {
            const current = toSheet(event)
            const width = Math.abs(current.x - start.x)
            const height = Math.abs(current.y - start.y)
            if (!area && Math.hypot(width, height) * canvasZoom < DRAG_THRESHOLD_PX) return
            area = { x: Math.min(start.x, current.x), y: Math.min(start.y, current.y), width, height }
            Object.assign(marquee.style, {
                display: 'block',
                left: `${area.x * canvasZoom}px`, top: `${area.y * canvasZoom}px`,
                width: `${width * canvasZoom}px`, height: `${height * canvasZoom}px`,
            })
        }
        const handleUp = () => {
            window.removeEventListener('mousemove', handleMove)
            window.removeEventListener('mouseup', handleUp)
            marquee.style.display = 'none'
            if (area) setSelectedIds([...new Set([...keptIds, ...getElementsInArea(canvasElements, area)])])
        }
        window.addEventListener('mousemove', handleMove)
        window.addEventListener('mouseup', handleUp)
    }

    // Drag, Drop and Resize Implementation
    const handleWorkbenchMouseDown = (e: MouseEvent) => {
        if (e.button !== 0) return
        const keptIds = e.shiftKey ? selectedIds : []
        setSelectedIds(keptIds)
        setReferenceId(null)
        startMarquee(e, keptIds)
    }

    const handleMouseDownOnElement = (e: MouseEvent, id: string) => {
        e.stopPropagation()
        const targetIds = expandToLayoutGroups(elements, [id])
        const wasSelected = selectedIds.includes(id)

        if (!wasSelected) setReferenceId(null)
        setPointedId(id)
        if (e.button !== 0) {
            if (!wasSelected) setSelectedIds(targetIds)
            return
        }

        const newSelectedIds = e.shiftKey
            ? wasSelected
                ? selectedIds.filter(selectedId => !targetIds.includes(selectedId))
                : [...new Set([...selectedIds, ...targetIds])]
            : wasSelected ? selectedIds : targetIds
        setSelectedIds(newSelectedIds)

        // Un fondo bloqueado no se mueve: arrastrar sobre él dibuja el recuadro de selección.
        if (elements.find(el => el.id === id)?.locked) {
            startMarquee(e, e.shiftKey ? selectedIds : [])
            return
        }

        const movable = elements.filter(el => newSelectedIds.includes(el.id) && !el.locked)
        if (!canvasRef.current || movable.length === 0) return
        const rect = canvasRef.current.getBoundingClientRect()
        setDragStart({
            referenceCandidate: wasSelected && !e.shiftKey && selectedIds.length > 1 ? id : null,
            mouseX: (e.clientX - rect.left) / canvasZoom,
            mouseY: (e.clientY - rect.top) / canvasZoom,
            origins: new Map(movable.map(el => [el.id, { x: el.x, y: el.y, width: el.width, height: el.height }])),
        })
        setIsDragging(true)
    }

    const handleElementDoubleClick = (el: TemplateElement) => {
        if (el.locked) {
            toast('El elemento está bloqueado.')
        } else if (el.type === 'text') {
            startTextEditing(el.id)
        } else {
            // Dentro de un grupo, el doble clic elige solo ese elemento.
            setSelectedIds([el.id])
        }
    }

    const handleContextMenu = (e: MouseEvent) => {
        if (editingTextId) return
        e.preventDefault()
        setContextMenu({ x: e.clientX, y: e.clientY })
    }

    const closeContextMenu = useCallback(() => setContextMenu(null), [])

    /** Líneas a las que se pega lo que se está moviendo: hoja, margen, guías y demás elementos. */
    const getSnapLines = useCallback((movingIds: Set<string>): SnapLine[] => {
        const sheet: ElementBox = { x: 0, y: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT }
        const margin: ElementBox = {
            x: printSafeMarginPx, y: printSafeMarginPx,
            width: CANVAS_WIDTH - printSafeMarginPx * 2, height: CANVAS_HEIGHT - printSafeMarginPx * 2,
        }
        const others = getPageElements(elementsRef.current, currentPage).filter(el => !el.groupId && !movingIds.has(el.id))
        return [
            ...getElementSnapLines(guides.visible ? [sheet, margin, ...others] : [sheet, ...others]),
            ...(guides.visible ? guides.custom.map(guide => ({ axis: guide.axis, position: guide.positionMm * PIXELS_PER_MM })) : []),
        ]
    }, [CANVAS_HEIGHT, CANVAS_WIDTH, currentPage, guides, printSafeMarginPx])

    const handleResizeMouseDown = (e: MouseEvent, id: string, handle: string) => {
        e.stopPropagation()
        setSelectedIds([id])
        setResizingElementId(id)

        const el = elements.find(el => el.id === id)
        if (!el || !canvasRef.current) return

        setResizeStartMouse({ x: e.clientX, y: e.clientY })
        setResizeStartRect({ x: el.x, y: el.y, w: el.width, h: el.height })
        setResizeHandle(handle)
        setIsResizing(true)
    }

    const dragMovedRef = useRef(false)

    useEffect(() => {
        // La referencia se actualiza de inmediato para no perder el último tramo al soltar.
        const previewGeometry = (update: (el: TemplateElement) => TemplateElement) => {
            elementsRef.current = elementsRef.current.map(update)
            setElements(elementsRef.current)
        }

        const handleMouseMove = (e: globalThis.MouseEvent) => {
            if (isDragging && dragStart && canvasRef.current) {
                const rect = canvasRef.current.getBoundingClientRect()
                let dx = (e.clientX - rect.left) / canvasZoom - dragStart.mouseX
                let dy = (e.clientY - rect.top) / canvasZoom - dragStart.mouseY
                if (!dragMovedRef.current && Math.hypot(dx, dy) * canvasZoom < DRAG_THRESHOLD_PX) return
                dragMovedRef.current = true

                const bounds = getBounds([...dragStart.origins.values()])
                const snap = guides.snap && !e.altKey
                    ? snapBox({ ...bounds, x: bounds.x + dx, y: bounds.y + dy }, getSnapLines(new Set(dragStart.origins.keys())), SNAP_DISTANCE_PX / canvasZoom)
                    : { dx: 0, dy: 0, guides: [] }
                dx += snap.dx
                dy += snap.dy
                setSnapLines(snap.guides)

                previewGeometry(el => {
                    const origin = dragStart.origins.get(el.id)
                    if (!origin) return el
                    if (el.type === 'rectangle') {
                        return { ...el, ...moveRectangleWithinCanvas(el, origin.x + dx, origin.y + dy, CANVAS_WIDTH, CANVAS_HEIGHT) }
                    }
                    return { ...el, x: Math.round(origin.x + dx), y: Math.round(origin.y + dy) }
                })
            } else if (isResizing && resizingElementId && resizeStartRect && resizeStartMouse) {
                const start: ElementBox = { x: resizeStartRect.x, y: resizeStartRect.y, width: resizeStartRect.w, height: resizeStartRect.h }
                const moved = { dx: (e.clientX - resizeStartMouse.x) / canvasZoom, dy: (e.clientY - resizeStartMouse.y) / canvasZoom, guides: [] }
                const { dx, dy, guides: activeLines } = guides.snap && !e.altKey && resizeHandle
                    ? snapResize(start, resizeHandle, moved.dx, moved.dy, getSnapLines(new Set([resizingElementId])), SNAP_DISTANCE_PX / canvasZoom)
                    : moved
                setSnapLines(activeLines)

                previewGeometry(el => {
                    if (el.id === resizingElementId) {
                        if (el.type === 'rectangle' && resizeHandle) {
                            return { ...el, ...resizeRectangleWithinCanvas({ x: resizeStartRect.x, y: resizeStartRect.y, width: resizeStartRect.w, height: resizeStartRect.h }, resizeHandle, dx, dy, CANVAS_WIDTH, CANVAS_HEIGHT) }
                        }
                        let { x, y, w, h } = resizeStartRect

                        if (resizeHandle?.includes('e')) w += dx
                        if (resizeHandle?.includes('w')) { w -= dx; x += dx }
                        if (resizeHandle?.includes('s')) h += dy
                        if (resizeHandle?.includes('n')) { h -= dy; y += dy }

                        // Minimum size constrains
                        if (w < 2) { w = 2; x = el.x }
                        if (h < 2) { h = 2; y = el.y }

                        return { ...el, x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) }
                    }
                    return el
                })
            }
        }

        const handleMouseUp = () => {
            // Un clic sin movimiento no gasta un paso de deshacer.
            if (!sameGeometry(elementsRef.current, history.entries[history.index])) commitHistory(elementsRef.current)
            const candidate = dragStart?.referenceCandidate
            if (candidate && !dragMovedRef.current) setReferenceId(current => current === candidate ? null : candidate)
            dragMovedRef.current = false
            setDragStart(null)
            setSnapLines([])
            setIsDragging(false)
            setIsResizing(false)
            setResizingElementId(null)
            setResizeHandle(null)
        }

        if (isDragging || isResizing) {
            window.addEventListener('mousemove', handleMouseMove)
            window.addEventListener('mouseup', handleMouseUp)
        }

        return () => {
            window.removeEventListener('mousemove', handleMouseMove)
            window.removeEventListener('mouseup', handleMouseUp)
        }
    }, [CANVAS_HEIGHT, CANVAS_WIDTH, canvasZoom, isDragging, isResizing, dragStart, guides.snap, getSnapLines, history, resizeStartRect, resizeStartMouse, resizeHandle, resizingElementId, commitHistory])

    const activeEl = selectedIds.length === 1 ? elements.find(e => e.id === selectedIds[0]) : null
    const activeReferenceId = selectedIds.length > 1 && referenceId && selectedIds.includes(referenceId) ? referenceId : null
    const alignSuffix = activeReferenceId ? ' con la referencia' : ''
    const isCompositePreview = Boolean(previewData?.[COMPOSITE_PREVIEW_KEY])
    // La mezcla muestra todo a la vez; con un producto real se aplican las condiciones.
    const canvasElements = isPreviewMode && enrichedData && !isCompositePreview
        ? filterVisibleElements(pageElements, field => getVariableValue(enrichedData, field))
        : pageElements
    const effectiveTemplateFontFamily = getTemplateFontCssStack(templateFontFamily)
    const templateFontLabel = getTemplateFontLabel(templateFontFamily)
    const activeDocumentQrPreviewUrl = activeEl?.type === 'document_qr'
        ? activeEl.documentQrMode === 'fixed'
            ? resolveFixedDocumentQrUrl(activeEl.publicSlug)
            : resolveFixedDocumentQrUrl(previewDocumentQrUrls[String(activeEl.documentSlot || '')] || '')
        : ''

    useEffect(() => {
        const nextTab =
            selectedIds.length === 0
                ? 'template'
                : selectedIds.length === 1
                    ? 'element'
                    : null

        if (!nextTab) return

        const timer = window.setTimeout(() => {
            setPropertiesPanelTab(prev => prev === 'layers' ? prev : nextTab)
        }, 0)

        return () => window.clearTimeout(timer)
    }, [selectedIds])

    const selectedElements = elements.filter(el => selectedIds.includes(el.id))
    const firstSelectedText = selectedElements.find(isTextElement)
    const selectedTextFormat = firstSelectedText
        ? readFormat(createTextRoot(firstSelectedText), null, getElementTextFormat(firstSelectedText))
        : null
    const textFormat = editingTextId ? editingFormat ?? selectedTextFormat : selectedTextFormat
    const isLayoutGroupSelected = selectedElements.some(el => el.layoutGroupId)
    const isSelectionLocked = selectedElements.length > 0 && selectedElements.every(el => el.locked)
    const canCreateIconRow = selectedIds.length > 1 && selectedElements.every(el => el.type === 'image' || el.type === 'dynamic_image')

    const variableOptions = isExternalDataSource && datasetSchema.length > 0 ? (
        <>
            <optgroup label="Dataset Externo">
                {datasetSchema.map(field => <option key={field.key} value={field.key}>{field.label}</option>)}
            </optgroup>
            {renderVariableOptionGroups([PRINT_RUNTIME_VARIABLE_GROUP])}
        </>
    ) : renderVariableOptionGroups(templateVariableGroups)

    const contextActions: ContextAction[] = selectedElements.length === 0
        ? [{ label: 'Pegar', icon: <ClipboardPaste />, shortcut: 'Ctrl+V', onSelect: pasteElements }]
        : [
            ...(activeEl?.type === 'text' && !activeEl.locked ? [{ label: 'Editar texto', icon: <Pencil />, shortcut: 'Enter', onSelect: () => startTextEditing(activeEl.id) }] : []),
            { label: 'Copiar', icon: <Copy />, shortcut: 'Ctrl+C', onSelect: copySelectedElements },
            { label: 'Pegar', icon: <ClipboardPaste />, shortcut: 'Ctrl+V', onSelect: pasteElements },
            { label: 'Duplicar', icon: <Copy />, shortcut: 'Ctrl+D', onSelect: duplicateSelectedElements },
            { label: 'Traer al frente', icon: <BringToFront />, startsGroup: true, onSelect: () => moveSelectedLayers('front') },
            { label: 'Subir una capa', icon: <BringToFront />, onSelect: () => moveSelectedLayers('forward') },
            { label: 'Bajar una capa', icon: <SendToBack />, onSelect: () => moveSelectedLayers('backward') },
            { label: 'Enviar al fondo', icon: <SendToBack />, onSelect: () => moveSelectedLayers('back') },
            ...(selectedIds.length > 1 && pointedId && selectedIds.includes(pointedId) ? [{
                label: activeReferenceId === pointedId ? 'Quitar como referencia' : 'Alinear con este como referencia',
                icon: <Crosshair />,
                startsGroup: true,
                onSelect: () => setReferenceId(activeReferenceId === pointedId ? null : pointedId),
            }] : []),
            ...(selectedIds.length > 1 ? [{ label: 'Agrupar sin mover', icon: <Group />, shortcut: 'Ctrl+G', startsGroup: true, onSelect: () => toggleLayoutGroup(true) }] : []),
            ...(isLayoutGroupSelected ? [{ label: 'Desagrupar', icon: <Ungroup />, shortcut: 'Ctrl+Shift+G', onSelect: () => toggleLayoutGroup(false) }] : []),
            ...(canCreateIconRow ? [{ label: 'Crear fila automática de iconos', icon: <LayoutGrid />, onSelect: groupElements }] : []),
            ...(activeEl?.type === 'icon_group' ? [{ label: 'Separar fila de iconos', icon: <Combine />, startsGroup: true, onSelect: ungroupElements }] : []),
            { label: isSelectionLocked ? 'Desbloquear' : 'Bloquear', icon: isSelectionLocked ? <LockOpen /> : <Lock />, startsGroup: true, onSelect: () => toggleLock(selectedIds) },
            { label: 'Eliminar', icon: <Trash2 />, shortcut: 'Supr', danger: true, onSelect: removeSelectedElements },
        ]

    /** Marco y manijas por encima de todo, para no alterar el orden visible de las capas. */
    const renderSelectionFrame = (el: TemplateElement) => {
        const handleClass = "pointer-events-auto absolute w-2.5 h-2.5 bg-white border border-blue-600 rounded-full"
        const canResize = selectedIds.length === 1 && !el.locked && editingTextId !== el.id
        return (
            <div
                key={`frame-${el.id}`}
                data-reference={activeReferenceId === el.id || undefined}
                className={cn('pointer-events-none absolute z-20', activeReferenceId === el.id ? 'ring-[3px]' : 'ring-1', el.locked ? 'ring-amber-500' : 'ring-blue-500')}
                style={{ left: el.x, top: el.y, width: el.width, height: el.height }}
            >
                {canResize && (
                    <>
                        <div className={`${handleClass} -top-1.5 -left-1.5 cursor-nwse-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'nw')} />
                        <div className={`${handleClass} -top-1.5 -right-1.5 cursor-nesw-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'ne')} />
                        <div className={`${handleClass} -bottom-1.5 -left-1.5 cursor-nesw-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'sw')} />
                        <div className={`${handleClass} -bottom-1.5 -right-1.5 cursor-nwse-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'se')} />
                        <div className={`${handleClass} top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'w')} />
                        <div className={`${handleClass} top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'e')} />
                        <div className={`${handleClass} left-1/2 -top-1.5 -translate-x-1/2 cursor-ns-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'n')} />
                        <div className={`${handleClass} left-1/2 -bottom-1.5 -translate-x-1/2 cursor-ns-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 's')} />
                    </>
                )}
            </div>
        )
    }

    const renderGuideLine = (line: SnapLine, key: string, className: string) => (
        <div
            key={key}
            aria-hidden="true"
            className={cn('pointer-events-none absolute', className)}
            style={line.axis === 'x'
                ? { left: line.position, top: 0, bottom: 0, borderLeftWidth: 1 }
                : { top: line.position, left: 0, right: 0, borderTopWidth: 1 }}
        />
    )

    return (
        <div className="flex flex-col gap-2 xl:min-h-0 xl:flex-1 xl:flex-row xl:overflow-hidden">
            {/* Toolbar / Canvas Area */}
            <div className="flex min-w-0 flex-col gap-2 xl:min-h-0 xl:flex-1 xl:overflow-hidden">
                <div className="shrink-0 rounded-lg border bg-white shadow-sm">
                    <div className="flex flex-wrap items-center gap-0.5 px-1.5 py-1">
                        <div className="flex items-center gap-0.5" role="toolbar" aria-label="Agregar elementos al lienzo">
                            <IconButton label="Agregar texto" onClick={() => addElement('text')}><Type /></IconButton>
                            <IconButton label="Agregar variable" onClick={() => addElement('dynamic_text')}><Braces /></IconButton>
                            <IconButton label="Agregar imagen o logo" onClick={() => addElement('image')}><ImageIcon /></IconButton>
                            <IconButton
                                label={isCoreCatalog && catalogScope === 'family'
                                    ? 'Los iconos condicionales requieren atributos de referencia.'
                                    : 'Agregar icono variable: aparece o desaparece según el producto'}
                                onClick={() => addElement('dynamic_image')}
                                disabled={isCoreCatalog && catalogScope === 'family'}
                            >
                                <ImagePlay />
                            </IconButton>
                            <IconButton
                                label={isCoreCatalog && catalogScope !== 'sku'
                                    ? 'El código de barras solo está disponible para plantillas de SKU completo.'
                                    : 'Agregar código de barras'}
                                onClick={() => addElement('barcode')}
                                disabled={isCoreCatalog && catalogScope !== 'sku'}
                            >
                                <Barcode />
                            </IconButton>
                            <IconButton label="Agregar QR de documentos públicos" onClick={() => addElement('document_qr')}><QrCode /></IconButton>
                            <IconButton label="Agregar línea" onClick={() => addElement('dashed_line')}><Minus /></IconButton>
                            <IconButton label="Agregar rectángulo" onClick={() => addElement('rectangle')}><Square /></IconButton>
                        </div>
                        <ToolDivider />
                        <IconButton label="Deshacer (Ctrl+Z)" disabled={!canUndo} onClick={undo}><Undo2 /></IconButton>
                        <IconButton label="Rehacer (Ctrl+Y)" disabled={!canRedo} onClick={redo}><Redo2 /></IconButton>

                        {canUseSecondPage && (
                            <>
                                <ToolDivider />
                                <div role="group" aria-label="Hoja que se está viendo" className="flex items-center gap-0.5">
                                    {TEMPLATE_PAGES.map(page => (
                                        <button
                                            key={page}
                                            type="button"
                                            aria-pressed={currentPage === page}
                                            onClick={() => showPage(page)}
                                            className={cn(
                                                'h-7 rounded-md px-2 text-[11px] font-semibold',
                                                currentPage === page ? 'bg-indigo-100 text-indigo-700' : 'text-slate-600 hover:bg-slate-100',
                                            )}
                                        >
                                            Hoja {page}
                                        </button>
                                    ))}
                                </div>
                            </>
                        )}

                        <div className="ml-auto flex flex-wrap items-center gap-0.5">
                            <IconButton label="Alejar lienzo" disabled={!canZoomOut} onClick={() => zoomCanvasBy(-CANVAS_ZOOM_STEP)}><ZoomOut /></IconButton>
                            <button
                                type="button"
                                onClick={() => updateCanvasZoom(1)}
                                className="h-7 min-w-10 rounded-md px-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                                title="Volver a 100%"
                            >
                                {zoomPercent}%
                            </button>
                            <IconButton label="Acercar lienzo" disabled={!canZoomIn} onClick={() => zoomCanvasBy(CANVAS_ZOOM_STEP)}><ZoomIn /></IconButton>
                            <IconButton label="Ajustar hoja al área visible" onClick={fitCanvasToWorkbench}><Maximize /></IconButton>
                            <GuidesPopover guides={guides} widthMm={template.width_mm} heightMm={template.height_mm} onChange={updateGuides} />
                            <IconButton label={isPanelOpen ? 'Ocultar propiedades' : 'Mostrar propiedades'} active={isPanelOpen} onClick={() => setIsPanelOpen(prev => !prev)}><PanelRight /></IconButton>
                            <ToolDivider />
                            <IconButton label={isPreviewMode ? 'Salir de la vista previa' : 'Vista previa con un producto'} active={isPreviewMode} onClick={handleTogglePreview}>
                                {isPreviewMode ? <EyeOff /> : <Eye />}
                            </IconButton>
                            <Button
                                size="xs"
                                title={isModified ? 'Guardar cambios' : 'No hay cambios por guardar'}
                                onClick={handleSave}
                                disabled={isSaving || !isModified || (isCoreCatalog && scopeValidationIssues.length > 0)}
                            >
                                {isSaving ? <Loader2 className="animate-spin" /> : <Save />}
                                Guardar
                            </Button>
                        </div>
                    </div>

                    <div className="flex min-h-9 flex-wrap items-center gap-0.5 border-t border-slate-100 px-1.5 py-1">
                        {textFormat && (
                            <>
                                <TextFormatBar
                                    format={textFormat}
                                    weights={FONT_WEIGHT_OPTIONS}
                                    onFormat={applyTextFormat}
                                    onClear={clearTextFormat}
                                    showUnderline={firstSelectedText?.type === 'text'}
                                    variableOptions={editingTextId ? variableOptions : undefined}
                                    onInsertVariable={key => richTextRef.current?.insertVariable(key)}
                                />
                                {!editingTextId && <ToolDivider />}
                            </>
                        )}
                        {selectedIds.length === 1 && !editingTextId && (
                            <>
                                <IconButton label="Centrar horizontalmente en el lienzo" onClick={() => alignWorkspace('center_h')}><AlignHorizontalSpaceAround /></IconButton>
                                <IconButton label="Centrar verticalmente en el lienzo" onClick={() => alignWorkspace('center_v')}><AlignVerticalSpaceAround /></IconButton>
                            </>
                        )}
                        {selectedIds.length > 1 && (
                            <>
                                <IconButton label={`Alinear bordes izquierdos${alignSuffix}`} onClick={() => alignSelection('left')}><AlignHorizontalJustifyStart /></IconButton>
                                <IconButton label={`Alinear centros en horizontal${alignSuffix}`} onClick={() => alignSelection('center')}><AlignHorizontalJustifyCenter /></IconButton>
                                <IconButton label={`Alinear bordes derechos${alignSuffix}`} onClick={() => alignSelection('right')}><AlignHorizontalJustifyEnd /></IconButton>
                                <IconButton label={`Alinear bordes superiores${alignSuffix}`} onClick={() => alignSelection('top')}><AlignVerticalJustifyStart /></IconButton>
                                <IconButton label={`Alinear centros en vertical${alignSuffix}`} onClick={() => alignSelection('middle')}><AlignVerticalJustifyCenter /></IconButton>
                                <IconButton label={`Alinear bordes inferiores${alignSuffix}`} onClick={() => alignSelection('bottom')}><AlignVerticalJustifyEnd /></IconButton>
                                <IconButton label="Distribuir en horizontal (3 o más)" disabled={selectedIds.length < 3} onClick={() => distributeSelection('x')}><AlignHorizontalDistributeCenter /></IconButton>
                                <IconButton label="Distribuir en vertical (3 o más)" disabled={selectedIds.length < 3} onClick={() => distributeSelection('y')}><AlignVerticalDistributeCenter /></IconButton>
                                <ToolDivider />
                                {isLayoutGroupSelected
                                    ? <IconButton label="Desagrupar (Ctrl+Shift+G)" onClick={() => toggleLayoutGroup(false)}><Ungroup /></IconButton>
                                    : <IconButton label="Agrupar sin mover (Ctrl+G)" onClick={() => toggleLayoutGroup(true)}><Group /></IconButton>}
                                {canCreateIconRow && (
                                    <IconButton label="Crear fila automática: acomoda los iconos uno al lado del otro" onClick={groupElements}><LayoutGrid /></IconButton>
                                )}
                            </>
                        )}
                        {selectedIds.length > 0 && !editingTextId && (
                            <>
                                {activeEl?.type === 'icon_group' && (
                                    <IconButton label="Separar fila de iconos" onClick={ungroupElements}><Combine /></IconButton>
                                )}
                                <IconButton label={isSelectionLocked ? 'Desbloquear' : 'Bloquear'} active={isSelectionLocked} onClick={() => toggleLock(selectedIds)}>
                                    {isSelectionLocked ? <Lock /> : <LockOpen />}
                                </IconButton>
                                <IconButton label="Duplicar (Ctrl+D)" onClick={duplicateSelectedElements}><Copy /></IconButton>
                                <IconButton label="Eliminar (Supr)" className="text-red-600 hover:text-red-700" onClick={removeSelectedElements}><Trash2 /></IconButton>
                            </>
                        )}
                    </div>
                </div>

                <MinimumFontNotice />

                {/* Secondary Preview Toolbar — Dedicated space for navigation controls */}
                {isPreviewMode && (
                    <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg border border-indigo-100/50 bg-indigo-50/50 px-1.5 py-1 shadow-sm">
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={handleLongestPreview}
                            disabled={isLoadingRandom}
                            title="Mezcla el valor más largo de cada variable y todos los iconos posibles"
                            className="h-7 shrink-0 px-2 text-xs font-medium"
                        >
                            <Maximize className="mr-1.5 h-3.5 w-3.5" />
                            Variables más largas
                        </Button>

                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={handleRandomPreview}
                            disabled={isLoadingRandom}
                            title="Cargar un producto aleatorio en el preview"
                            className="h-7 shrink-0 px-2 text-xs font-medium"
                        >
                            {isLoadingRandom
                                ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                : <Shuffle className="mr-1.5 h-3.5 w-3.5" />}
                            Aleatorio
                        </Button>

                        {isCoreCatalog && (
                            <div className="relative w-full min-w-0 flex-1 basis-full sm:min-w-[14rem] sm:basis-[18rem]">
                                <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-3.5 w-3.5 -translate-y-1/2 text-indigo-400" />
                                <Input
                                    type="search"
                                    value={previewSearchQuery}
                                    onChange={(event) => {
                                        const nextQuery = event.target.value
                                        setPreviewSearchQuery(nextQuery)
                                        if (nextQuery.trim().length < 1) {
                                            setPreviewSearchResults([])
                                            setIsSearchingPreview(false)
                                        } else {
                                            setIsSearchingPreview(true)
                                        }
                                    }}
                                    onKeyDown={(event) => {
                                        if (event.key !== 'Enter') return
                                        const exactMatch = previewSearchResults.find((option) => (
                                            option.code.toLowerCase() === previewSearchQuery.trim().toLowerCase()
                                        ))
                                        if (exactMatch) void handleSelectPreviewTarget(exactMatch)
                                    }}
                                    placeholder={`Buscar ${getCatalogScopeLabel(catalogScope).toLowerCase()} por código o nombre...`}
                                    aria-label={`Buscar ${getCatalogScopeLabel(catalogScope).toLowerCase()} por código o nombre para la previsualización`}
                                    className="h-7 w-full border-indigo-200 bg-white pl-8 pr-8 text-xs shadow-none"
                                />
                                {isSearchingPreview || isLoadingSelectedPreview ? (
                                    <Loader2 className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-indigo-500" />
                                ) : previewSearchQuery ? (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setPreviewSearchQuery('')
                                            setPreviewSearchResults([])
                                        }}
                                        className="absolute right-2 top-1/2 rounded p-1 -translate-y-1/2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                        aria-label="Limpiar búsqueda de previsualización"
                                    >
                                        <X className="h-3.5 w-3.5" />
                                    </button>
                                ) : null}

                                {previewSearchQuery.trim().length >= 1 && (
                                    <div className="absolute z-30 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-indigo-100 bg-white p-1 shadow-lg">
                                        {isSearchingPreview ? (
                                            <p className="px-3 py-2 text-xs text-slate-400">Buscando coincidencias...</p>
                                        ) : previewSearchResults.length > 0 ? (
                                            previewSearchResults.map((option) => (
                                                <button
                                                    key={option.id}
                                                    type="button"
                                                    onClick={() => void handleSelectPreviewTarget(option)}
                                                    className="flex w-full flex-col rounded-md px-3 py-2 text-left transition-colors hover:bg-indigo-50"
                                                >
                                                    <span className="font-mono text-[11px] font-semibold text-indigo-700">{option.code}</span>
                                                    <span className="line-clamp-1 text-xs text-slate-700">{option.name}</span>
                                                    {option.detail && (
                                                        <span className="mt-0.5 text-[10px] text-slate-400">{option.detail}</span>
                                                    )}
                                                </button>
                                            ))
                                        ) : (
                                            <p className="px-3 py-2 text-xs text-slate-400">No hay coincidencias por código o nombre.</p>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                        {isCompositePreview ? (
                            <span className="ml-auto text-[11px] font-medium text-amber-700">Mezcla de productos, no es un producto real</span>
                        ) : (
                            <span className={cn('ml-auto text-[10px] italic text-indigo-300', previewData && 'hidden min-[1600px]:block')}>
                                Visualizando: {typeof previewData?.final_name_es === 'string' ? previewData.final_name_es : 'Cargando...'}
                            </span>
                        )}
                    </div>
                )}

                {/* The Canvas Area */}
                <div
                    ref={workbenchRef}
                    className="h-[55dvh] min-h-72 overflow-auto overscroll-contain rounded-lg border bg-slate-100 shadow-inner xl:h-auto xl:min-h-0 xl:flex-1"
                >
                    <div
                        onMouseDown={handleWorkbenchMouseDown}
                        className="min-h-full p-8 flex select-none items-start justify-center"
                        style={{ minWidth: scaledCanvasWidth + WORKBENCH_PADDING_PX * 2 }}
                    >
                        <div
                            style={{ width: scaledCanvasWidth, height: scaledCanvasHeight }}
                            className="relative shrink-0"
                        >
                            <div ref={marqueeRef} aria-hidden="true" className="pointer-events-none absolute z-40 hidden border border-blue-500 bg-blue-500/10" />
                            <div
                                ref={canvasRef}
                                onContextMenu={handleContextMenu}
                                translate="no"
                                style={{
                                    width: CANVAS_WIDTH,
                                    height: CANVAS_HEIGHT,
                                    transform: `scale(${canvasZoom})`,
                                    transformOrigin: 'top left',
                                }}
                                className="notranslate bg-white shadow-xl relative ring-1 ring-slate-200 select-none overflow-hidden"
                            >
                        {guides.visible && guides.marginMm > 0 && (
                            <div
                                aria-hidden="true"
                                className="pointer-events-none absolute z-0 border border-dashed border-indigo-400/80 bg-indigo-50/10"
                                style={{
                                    left: printSafeMarginPx,
                                    top: printSafeMarginPx,
                                    right: printSafeMarginPx,
                                    bottom: printSafeMarginPx,
                                }}
                            >
                                <span className="absolute -top-5 left-0 rounded bg-indigo-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-indigo-500">
                                    margen seguro {guides.marginMm} mm
                                </span>
                            </div>
                        )}
                        {/* Render elements */}
                        {canvasElements.filter(e => !e.groupId).map((el) => {
                            const isSelected = selectedIds.includes(el.id);

                            const renderElementInner = (childEl: TemplateElement) => (
                                <>
                                    {/* Dashed/Solid Line type */}
                                    {childEl.type === 'dashed_line' && (
                                        <div
                                            className="w-full h-full"
                                            style={
                                                (childEl.lineOrientation || 'horizontal') === 'vertical'
                                                    ? {
                                                        borderLeftStyle: childEl.borderStyle || 'solid',
                                                        borderLeftWidth: childEl.borderWidth || 2,
                                                        borderColor: childEl.color || '#334155',
                                                        height: '100%',
                                                        width: 0,
                                                        margin: '0 auto',
                                                    }
                                                    : {
                                                        borderBottomStyle: childEl.borderStyle || 'solid',
                                                        borderBottomWidth: childEl.borderWidth || 2,
                                                        borderColor: childEl.color || '#334155',
                                                        width: '100%',
                                                        height: 0,
                                                        margin: 'auto 0',
                                                    }
                                            }
                                        />
                                    )}

                                    {/* Image type */}
                                    {childEl.type === 'image' && (
                                        <div className="w-full h-full border-2 border-dashed border-gray-300 flex items-center justify-center bg-gray-50/50 overflow-hidden relative">
                                            {isPreviewMode ? (
                                                (() => {
                                                    const systemAsset = assets.find(a => a.name === childEl.content);
                                                    if (systemAsset && systemAsset.file_path) return <Image src={systemAsset.file_path} alt={childEl.content ? String(childEl.content) : ''} fill sizes="100vw" className="object-contain pointer-events-none" />
                                                    if (childEl.content === 'logo_empresa' || childEl.content === 'Logo Firplak general') {
                                                        const logoAsset = assets.find(a => (a.name === 'Logo Firplak general') || (a.type === 'logo' && typeof a.name === 'string' && a.name.toLowerCase().includes('logo')));
                                                        if (logoAsset && logoAsset.file_path) return <Image src={logoAsset.file_path} alt="Logo" fill sizes="100vw" className="object-contain pointer-events-none" />
                                                        return <span className="text-gray-400 text-[10px] text-center">[Logo No Encontrado]</span>
                                                    }
                                                    if (childEl.content === 'Isométrico' || childEl.content === 'isometrico_placeholder' || childEl.content === 'Isométrico (Placeholder)') {
                                                        if (previewData?.isometric_path) return <Image src={String(previewData.isometric_path)} alt="Isométrico" fill sizes="100vw" className="object-contain pointer-events-none" />
                                                        return <span className="text-red-500 text-[10px] font-bold text-center border border-red-200 bg-red-50 p-1 rounded">[FALTA ISOMÉTRICO]</span>
                                                    }
                                                    const asset = assets.find(a => a.id === childEl.content || a.name === childEl.content);
                                                    if (asset && asset.file_path) return <Image src={asset.file_path} alt={childEl.content ? String(childEl.content) : ''} fill sizes="100vw" className="object-contain pointer-events-none" />
                                                    return <span className="text-gray-400 text-xs font-semibold pointer-events-none p-1 text-center bg-white/70 rounded">[{childEl.content}]</span>
                                                })()
                                            ) : <span className="text-gray-400 text-xs font-semibold pointer-events-none p-1 text-center bg-white/70 rounded">[{childEl.content}]</span>}
                                        </div>
                                    )}

                                    {/* Dynamic Image type */}
                                    {childEl.type === 'dynamic_image' && (
                                        <DynamicImageElement 
                                            el={childEl} 
                                            isPreviewMode={isPreviewMode} 
                                            previewData={enrichedData} 
                                        />
                                    )}

                                    {/* Barcode type */}
                                    {childEl.type === 'barcode' && (
                                        <BarcodeElement
                                            el={{
                                                ...childEl,
                                                barcodeFormatResolved: resolveBarcodeFormat(childEl),
                                            }}
                                            rawValue={isPreviewMode && enrichedData && childEl.dataField ? enrichedData[childEl.dataField || ''] : undefined}
                                            sampleWhenEmpty={!isPreviewMode || !enrichedData}
                                            className="pointer-events-none"
                                        />
                                    )}

                                    {/* Public document QR type */}
                                    {childEl.type === 'document_qr' && (() => {
                                        const qrValue = childEl.documentQrMode === 'fixed'
                                            ? resolveFixedDocumentQrUrl(childEl.publicSlug)
                                            : resolveFixedDocumentQrUrl(previewDocumentQrUrls[String(childEl.documentSlot || '')] || '')
                                        const qrHidden = isPreviewMode && !qrValue

                                        return (
                                            <QrCodeElement
                                                el={{ ...childEl, qrHidden }}
                                                rawValue={qrValue || undefined}
                                                sampleWhenEmpty={!isPreviewMode || !qrValue}
                                                className="pointer-events-none"
                                            />
                                        )
                                    })()}

                                    {/* Text types */}
                                    {(childEl.type === 'dynamic_text' || childEl.type === 'text') && (
                                        <div style={{ position: 'absolute', left: '50%', top: '50%', width: childEl.textRotation === 90 || childEl.textRotation === 270 ? childEl.height : childEl.width, height: childEl.textRotation === 90 || childEl.textRotation === 270 ? childEl.width : childEl.height, transform: `translate(-50%, -50%) rotate(${childEl.textRotation || 0}deg)` }}>
                                        {editingTextId === childEl.id ? (
                                            <div
                                                className={`flex h-full w-full cursor-text select-text flex-col ${childEl.verticalAlign === 'top' ? 'justify-start' : childEl.verticalAlign === 'bottom' ? 'justify-end' : 'justify-center'}`}
                                                onMouseDown={e => e.stopPropagation()}
                                                onDoubleClick={e => e.stopPropagation()}
                                            >
                                                <RichTextSurface
                                                    handleRef={richTextRef}
                                                    content={childEl.content || ''}
                                                    base={getElementTextFormat(childEl)}
                                                    onChange={updateEditingText}
                                                    onFormatChange={setEditingFormat}
                                                    onFinish={finishTextEditing}
                                                    autoFocus
                                                    ariaLabel="Texto del elemento"
                                                    style={{
                                                        textAlign: childEl.textAlign || 'left',
                                                        width: '100%',
                                                        wordBreak: 'break-word',
                                                        whiteSpace: 'pre-wrap',
                                                        padding: '0 2px',
                                                        lineHeight: childEl.lineHeight || 1.2,
                                                        letterSpacing: childEl.letterSpacing ? `${childEl.letterSpacing}em` : undefined,
                                                    }}
                                                />
                                            </div>
                                        ) : (
                                        <OverflowText
                                            textAlign={childEl.textAlign}
                                            verticalAlign={childEl.verticalAlign}
                                            type={childEl.type}
                                            dataField={childEl.dataField}
                                            fontSize={childEl.fontSize}
                                            lineHeight={childEl.lineHeight}
                                            letterSpacing={childEl.letterSpacing}
                                            width={childEl.textRotation === 90 || childEl.textRotation === 270 ? childEl.height : childEl.width}
                                            height={childEl.textRotation === 90 || childEl.textRotation === 270 ? childEl.width : childEl.height}
                                            textTransform={childEl.textTransform}
                                            text={childEl.type === 'dynamic_text' ? `{${childEl.dataField}}` : (childEl.content || '')}
                                            isPreviewMode={isPreviewMode}
                                            previewData={previewData}
                                        />
                                        )}
                                        </div>
                                    )}
                                </>
                            );

                            return (
                                <div
                                    key={el.id}
                                    onMouseDown={(e) => handleMouseDownOnElement(e, el.id)}
                                    onDoubleClick={() => handleElementDoubleClick(el)}
                                    className={`absolute flex items-center justify-center ${el.locked ? 'cursor-default' : 'cursor-move'} ${isSelected ? '' : 'hover:ring-1 hover:ring-blue-300'}`}
                                    style={{
                                        left: el.x,
                                        top: el.y,
                                        width: el.width,
                                        height: el.height,
                                        fontSize: `${el.fontSize}pt`,
                                        fontWeight: el.fontWeight || 'normal',
                                        fontStyle: el.fontStyle,
                                        fontFamily: getTextFontCssStack(templateFontFamily, el.textFontFamily ? secondaryFontFamily : undefined),
                                        color: el.color,
                                        backgroundColor: el.type === 'icon_group' ? (isPreviewMode ? 'transparent' : 'rgba(238, 242, 255, 0.4)') : el.backgroundColor,
                                        border: el.type === 'icon_group' && !isPreviewMode ? '1px dashed #818cf8' : undefined,
                                        ...(el.type === 'rectangle' ? getRectangleStyle(el) : {}),
                                        textTransform: resolveCssTextTransform(el.textTransform)
                                    }}
                                >
                                    {el.type === 'icon_group' && !isPreviewMode && elements.filter(c => c.groupId === el.id).length === 0 && (
                                        <span className="text-indigo-400 text-[10px] absolute -top-4 pointer-events-none bg-white px-1 leading-none rounded">Grupo Vacío</span>
                                    )}

                                    {el.type === 'icon_group' ? (
                                        <div 
                                            className="w-full h-full flex overflow-hidden pointer-events-none p-1"
                                            style={{
                                                gap: `${el.groupGapMM ?? 2}mm`,
                                                justifyContent: el.groupAlign || 'flex-start',
                                                flexWrap: el.groupWrap ? 'wrap' : 'nowrap',
                                                alignItems: 'center'
                                            }}
                                        >
                                            {canvasElements.filter(child => child.groupId === el.id).map(child => {
                                                const isChildSelected = selectedIds.includes(child.id);
                                                // Pre-calculate URL to force dropping non-rendered content in flex container correctly
                                                const iconUrl = child.type === 'dynamic_image' && isPreviewMode ? enrichedData?.[`${child.dataField}_url`] : true;
                                                if (!iconUrl) return null; // Complete flexbox collapse when no URL is verified

                                                return (
                                                    <div 
                                                        key={child.id}
                                                        onMouseDown={(e) => handleMouseDownOnElement(e, child.id)}
                                                        className={`relative flex items-center justify-center pointer-events-auto cursor-pointer shrink-0 ${isChildSelected ? 'ring-2 ring-indigo-500 z-10' : 'hover:ring-1 hover:ring-indigo-300'}`}
                                                        style={{
                                                            width: child.width,
                                                            height: child.height 
                                                        }}
                                                    >
                                                        {renderElementInner(child)}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        renderElementInner(el)
                                    )}
                                </div>
                            )
                        })}
                        {selectedElements.filter(el => !el.groupId).map(renderSelectionFrame)}
                        {guides.visible && guides.custom.map(guide => renderGuideLine(
                            { axis: guide.axis, position: guide.positionMm * PIXELS_PER_MM }, guide.id, 'z-10 border-dashed border-teal-500/70',
                        ))}
                        {snapLines.map((line, index) => renderGuideLine(line, `snap-${index}`, 'z-30 border-pink-500'))}
                            </div>
                        </div>
                    </div>
                </div>
                {contextMenu && <CanvasContextMenu position={contextMenu} actions={contextActions} onClose={closeContextMenu} />}
            </div>

            {/* Properties Panel */}
            <div className={cn('flex w-full shrink-0 flex-col xl:h-full xl:w-64', !isPanelOpen && 'hidden')}>
                <Card className="flex flex-1 flex-col gap-0 overflow-hidden rounded-lg bg-slate-50/50 py-0 shadow-sm xl:min-h-0">
                    <div className="flex shrink-0 items-center gap-0.5 border-b border-slate-200 bg-white p-1" role="tablist" aria-label="Propiedades">
                        {([
                            { tab: 'element', label: 'Elemento', icon: <Box /> },
                            { tab: 'template', label: 'Plantilla', icon: <FileEdit /> },
                            { tab: 'layers', label: 'Capas', icon: <Layers /> },
                        ] as const).map(({ tab, label, icon }) => (
                            <button
                                key={tab}
                                type="button"
                                role="tab"
                                aria-selected={propertiesPanelTab === tab}
                                className={cn(
                                    'flex h-7 flex-1 items-center justify-center gap-1 rounded-md text-[11px] font-semibold [&_svg]:size-3.5',
                                    propertiesPanelTab === tab ? 'bg-indigo-100 text-indigo-700' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700',
                                )}
                                onClick={() => setPropertiesPanelTab(tab)}
                            >
                                {icon}
                                {label}
                            </button>
                        ))}
                    </div>

                    <div className="p-2.5 pb-8 custom-scrollbar xl:flex-1 xl:overflow-y-auto">
                    {propertiesPanelTab === 'layers' ? (
                        <LayersPanel
                            elements={pageElements}
                            selectedIds={selectedIds}
                            imageNames={new Map(assets.map(asset => [String(asset.id), String(asset.name || '')]))}
                            onSelect={(id, event) => {
                                if (!event.shiftKey && !event.ctrlKey) setSelectedIds([id])
                                else setSelectedIds(prev => prev.includes(id) ? prev.filter(selectedId => selectedId !== id) : [...prev, id])
                            }}
                            onMove={(id, move) => moveSelectedLayers(move, [id])}
                            onToggleLock={id => toggleLock([id])}
                        />
                    ) : propertiesPanelTab === 'element' ? (
                        activeEl ? (
                        <div className="flex flex-col gap-3">
                            <p className="text-xs font-semibold text-slate-700">{getLayerTypeLabel(activeEl.type)}</p>

                            {/* Required Field Toggle */}
                            {(activeEl.type === 'text' || activeEl.type === 'dynamic_text' || activeEl.type === 'image' || activeEl.type === 'barcode' || activeEl.type === 'document_qr') && (
                                <div className="flex items-center gap-2" title="Bloquea la exportación si está vacío">
                                    <input 
                                        type="checkbox" 
                                        id="required-toggle"
                                        checked={activeEl.required || false}
                                        onChange={(e) => updateSelectedElements({ required: e.target.checked })}
                                        className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                    />
                                    <Label htmlFor="required-toggle" className="text-xs text-slate-700 cursor-pointer">
                                        Campo obligatorio
                                    </Label>
                                    {/* Barcode-specific settings live under the barcode element properties, not here. */}
                                </div>
                            )}

                            <VisibilityRuleEditor
                                key={activeEl.id}
                                rule={activeEl.visibleWhen}
                                variableOptions={variableOptions}
                                loadValues={field => getTemplateVariableValues(previewSource, field)}
                                onChange={visibleWhen => updateSelectedElements({ visibleWhen })}
                            />

                            {isTextElement(activeEl) && (
                                <label className="flex items-center justify-between gap-2 text-xs text-slate-700">
                                    Color del texto
                                    <span className="flex items-center gap-2">
                                        <span className="font-mono text-[11px] text-slate-500">{activeEl.color || '#000000'}</span>
                                        <input type="color"
                                            value={/^#[0-9a-f]{6}$/i.test(activeEl.color || '') ? activeEl.color : '#000000'}
                                            onChange={event => updateSelectedElements({ color: event.target.value })}
                                            className="h-7 w-9 cursor-pointer rounded border border-slate-200 bg-white p-0.5" />
                                    </span>
                                </label>
                            )}

                            {activeEl.type === 'icon_group' && (
                                <div className="flex flex-col gap-4 border border-indigo-100 bg-indigo-50/30 p-3 rounded-lg shadow-sm">
                                    <div>
                                        <Label className="text-xs text-slate-700 font-semibold mb-1 block">Espaciado entre Iconos (mm)</Label>
                                        <Input 
                                            type="number" 
                                            step="0.5"
                                            min="0"
                                            value={activeEl.groupGapMM ?? 2} 
                                            onChange={(e) => {
                                                const val = parseFloat(e.target.value);
                                                updateSelectedElements({ groupGapMM: isNaN(val) ? 0 : Math.max(0, val) });
                                            }} 
                                            className="h-8 shadow-sm text-sm" 
                                        />
                                    </div>
                                    <div>
                                        <Label className="text-xs text-slate-700 font-semibold mb-1 block">Alineación Interna</Label>
                                        <select 
                                            value={activeEl.groupAlign || 'flex-start'} 
                                            onChange={(e) => updateSelectedElements({ groupAlign: e.target.value as TemplateElement['groupAlign'] })}
                                            className="w-full text-sm h-8 rounded border-slate-200 outline-none"
                                        >
                                            <option value="flex-start">Izquierda</option>
                                            <option value="center">Centro</option>
                                            <option value="flex-end">Derecha</option>
                                            <option value="space-between">Nivelado a extremos</option>
                                        </select>
                                    </div>
                                    <div className="pt-2 border-t border-indigo-100">
                                        <Button variant="outline" size="sm" className="w-full text-xs text-red-600 border-red-200 hover:bg-red-50" onClick={ungroupElements}>
                                            <Combine className="w-4 h-4 mr-2" />
                                            Desagrupar
                                        </Button>
                                    </div>
                                </div>
                            )}

                            {activeEl.type === 'dynamic_text' && (
                                <div>
                                    <Label className="text-xs text-slate-700 font-semibold mb-1 block">Campo de Datos (Variable)</Label>
                                    <select
                                        className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                        value={activeEl.dataField || ''}
                                        onChange={(e) => updateSelectedElements({ dataField: e.target.value })}
                                    >
                                        <option value="" disabled>-- Selecciona una variable --</option>
                                        {isExternalDataSource && datasetSchema.length > 0 ? (
                                            <>
                                            <optgroup label="Dataset Externo">
                                                {datasetSchema.map(f => (
                                                    <option key={f.key} value={f.key}>{f.label}</option>
                                                ))}
                                            </optgroup>
                                            {renderVariableOptionGroups([PRINT_RUNTIME_VARIABLE_GROUP])}
                                            </>
                                        ) : (
                                            renderVariableOptionGroups(templateVariableGroups)
                                        )}
                                    </select>

                                </div>
                            )}

                            {activeEl.type === 'text' && editingTextId !== activeEl.id && (
                                <Button type="button" variant="outline" size="xs" className="w-full" disabled={activeEl.locked} onClick={() => startTextEditing(activeEl.id)}>
                                    <Pencil /> Editar en el lienzo
                                </Button>
                            )}

                            {activeEl.type === 'image' && (
                                <div>
                                    <Label className="text-xs text-slate-700 font-semibold mb-1 block">Recurso / Imagen</Label>
                                    <select
                                        className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                        value={activeEl.content || ''}
                                        onChange={(e) => updateSelectedElements({ content: e.target.value })}
                                    >
                                        <option value="Logo Firplak general">Logo Firplak general</option>
                                        <option value="Isométrico">Isométrico (Dinámico)</option>
                                        <option value="Icono RH Fijo">Icono RH Fijo</option>
                                        <option value="Icono Canto">Icono Canto</option>
                                        <option value="Icono Cierre Lento">Icono Cierre Lento</option>
                                        <option value="Icono Extensión Total">Icono Extensión Total</option>

                                        {assets.filter(a => ![
                                            'Logo Firplak general',
                                            'Isométrico',
                                            'Icono RH Fijo',
                                            'Icono Canto',
                                            'Icono Cierre Lento',
                                            'Icono Extensión Total'
                                        ].includes(a.name || '')).length > 0 && (
                                            <optgroup label="Assets (Base de Datos)">
                                                {assets
                                                    .filter(a => ![
                                                        'Logo Firplak general',
                                                        'Isométrico',
                                                        'Icono RH Fijo',
                                                        'Icono Canto',
                                                        'Icono Cierre Lento',
                                                        'Icono Extensión Total'
                                                    ].includes(a.name || ''))
                                                    ?.map(a => (
                                                        <option key={a.id} value={a.id}>{a.name}</option>
                                                    ))
                                                }
                                            </optgroup>
                                        )}
                                    </select>
                                </div>
                            )}

                            {/* dynamic_image properties */}
                            {activeEl.type === 'dynamic_image' && (
                                <div className="space-y-3">
                                    <div>
                                        <Label className="text-xs text-slate-700 font-semibold mb-1 block">Icono Condicional</Label>
                                        <select
                                            className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                            value={activeEl.dataField || 'icon_rh'}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                const updates: Partial<TemplateElement> = { dataField: val };
                                                if (val === 'icon_riel') {
                                                    updates.caption = '<div>{caption_es}<br>{caption_en}</div>';
                                                } else if (val === 'icon_bisagras') {
                                                    updates.caption = '<div>{caption_es}<br>{caption_en}</div>';
                                                } else if (val === 'icon_canto') {
                                                    updates.caption = '<div>{caption_es}<br>{caption_en}</div>';
                                                } else if (val === 'icon_rh') {
                                                    updates.caption = '<div>RH<br>Resistente a la humedad</div>';
                                                }
                                                updateSelectedElements(updates);
                                            }}
                                        >
                                            <option value="icon_rh">Icono RH — Resistente a la Humedad</option>
                                            <option value="icon_canto">Icono Canto — Borde de puertas</option>
                                            <option value="icon_bisagras">Icono Bisagras — Cierre Lento</option>
                                            <option value="icon_riel">Icono Riel — Extensión / Oculto</option>
                                            {/* Additional icons will be added here in future phases */}
                                        </select>
                                        <p className="text-[10px] text-slate-400 mt-1">
                                            El icono aparece o desaparece automáticamente según el producto. La imagen se toma del sistema de Recursos.
                                        </p>
                                    </div>

                                    <div>
                                        <Label className="text-xs text-slate-700 font-semibold mb-1 block">Caption (texto debajo del icono)</Label>
                                        <CaptionEditor
                                            key={activeEl.id}
                                            element={activeEl}
                                            onChange={(val) => updateSelectedElements({ caption: val })}
                                        />
                                        <p className="text-[10px] text-slate-400 mt-1">
                                            Selecciona texto para aplicar formato local: peso, tamaño, interlineado, alineación.
                                        </p>
                                    </div>

                                    <div className="border-t pt-3 mt-1">
                                        <Label className="text-[11px] text-slate-700 font-bold mb-2 flex items-center gap-1">
                                            <ImageIcon className="h-3 w-3" /> Tamaño Fijo del Icono (Estandarización)
                                        </Label>
                                        
                                        <div className="grid grid-cols-3 gap-2 mb-3">
                                            {[10, 15, 20].map(mm => (
                                                <Button
                                                    key={mm}
                                                    variant="outline"
                                                    size="sm"
                                                    className={cn(
                                                        "h-7 text-[10px] px-1 border-slate-200 hover:bg-indigo-50 hover:text-indigo-600 hover:border-indigo-200 transition-all",
                                                        ((activeEl.iconSizeMM || 15) === mm) && "bg-indigo-50 border-indigo-500 text-indigo-700 font-bold"
                                                    )}
                                                    onClick={() => updateSelectedElements({ 
                                                        iconSizeMM: mm
                                                    })}
                                                >
                                                    {mm} mm
                                                </Button>
                                            ))}
                                        </div>

                                        <div className="mb-3">
                                            <Label className="text-[10px] text-slate-500 mb-1 block">Tamaño Variable (Precisión 1mm)</Label>
                                            <div className="flex gap-2 items-center">
                                                <Input 
                                                    type="number" 
                                                    step="1"
                                                    min="1"
                                                    max="50"
                                                    className="h-8 text-sm" 
                                                    value={activeEl.iconSizeMM || 15} 
                                                    onChange={(e) => updateSelectedElements({ iconSizeMM: parseInt(e.target.value) || 15 })} 
                                                />
                                                <span className="text-[10px] text-slate-400 font-medium">mm</span>
                                            </div>
                                        </div>

                                        <div className="mb-3">
                                            <Label className="text-[10px] text-slate-500 mb-1 block">Separación con el Texto (Gap mm)</Label>
                                            <div className="flex gap-2 items-center">
                                                <Input 
                                                    type="number" 
                                                    step="0.5"
                                                    min="0"
                                                    max="20"
                                                    className="h-8 text-sm" 
                                                    value={activeEl.captionGapMM ?? 2} 
                                                    onChange={(e) => updateSelectedElements({ captionGapMM: parseFloat(e.target.value) || 0 })} 
                                                />
                                                <span className="text-[10px] text-slate-400 font-medium">mm</span>
                                            </div>
                                        </div>

                                        <div className="mb-4">
                                            <Label className="text-[11px] mb-1 block">Alineación Vertical del Bloque</Label>
                                            <div className="flex gap-1 bg-slate-100 p-1 rounded-md border border-slate-200">
                                                <Button 
                                                    title="Arriba"
                                                    size="icon" 
                                                    variant={activeEl.verticalAlign === 'top' ? 'default' : 'ghost'} 
                                                    className={cn("h-7 flex-1 shadow-none transition-all", activeEl.verticalAlign === 'top' ? "bg-white text-indigo-600 shadow-sm hover:bg-white" : "text-slate-500 hover:bg-slate-200")} 
                                                    onClick={() => updateSelectedElements({ verticalAlign: 'top' })}
                                                >
                                                    <AlignVerticalJustifyStart className="h-4 w-4" />
                                                </Button>
                                                <Button 
                                                    title="Centro"
                                                    size="icon" 
                                                    variant={activeEl.verticalAlign === 'middle' ? 'default' : 'ghost'} 
                                                    className={cn("h-7 flex-1 shadow-none transition-all", activeEl.verticalAlign === 'middle' ? "bg-white text-indigo-600 shadow-sm hover:bg-white" : "text-slate-500 hover:bg-slate-200")} 
                                                    onClick={() => updateSelectedElements({ verticalAlign: 'middle' })}
                                                >
                                                    <AlignVerticalJustifyCenter className="h-4 w-4" />
                                                </Button>
                                                <Button 
                                                    title="Abajo"
                                                    size="icon" 
                                                    variant={activeEl.verticalAlign === 'bottom' ? 'default' : 'ghost'} 
                                                    className={cn("h-7 flex-1 shadow-none transition-all", activeEl.verticalAlign === 'bottom' ? "bg-white text-indigo-600 shadow-sm hover:bg-white" : "text-slate-500 hover:bg-slate-200")} 
                                                    onClick={() => updateSelectedElements({ verticalAlign: 'bottom' })}
                                                >
                                                    <AlignVerticalJustifyEnd className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        </div>

                                        <div className="flex gap-2">
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-7 flex-1 text-[9px] text-slate-500 hover:text-indigo-600 border border-dashed border-slate-200"
                                                onClick={() => {
                                                    const max = Math.max(activeEl.width, activeEl.height)
                                                    updateSelectedElements({ width: max, height: max })
                                                }}
                                            >
                                                <div className="flex items-center gap-1.5">
                                                    <div className="w-2.5 h-2.5 border-2 border-current rounded-sm" />
                                                    Hacer Cuadrado el Recuadro
                                                </div>
                                            </Button>
                                        </div>
                                        <p className="text-[9.5px] text-slate-400 mt-2 italic">
                                            El icono mantendrá este tamaño fijo. Si el conjunto no cabe en el recuadro, verás una alerta de desbordamiento.
                                        </p>
                                    </div>
                                </div>
                            )}

                            {activeEl.type === 'barcode' && (
                                <div className="space-y-3">
                                    <Label className="text-xs text-slate-700 font-semibold mb-1 block">Variable a codificar en Barras</Label>
                                    <select
                                        className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                        value={activeEl.dataField || 'barcode_text'}
                                        onChange={(e) => {
                                            const nextField = e.target.value
                                            updateSelectedElements({
                                                dataField: nextField,
                                                barcodeFormat: nextField === 'code' ? 'code128' : 'ean13',
                                            })
                                        }}
                                    >
                                        <option value="barcode_text">{isCoreCatalog ? 'EAN configurado anteriormente' : 'Campo de Código de Barras EAN'}</option>
                                        {isCoreCatalog && catalogScope === 'sku' && (
                                            <>
                                                <option value="product_barcode">EAN propio del producto</option>
                                                <option value="sap_kit_barcode">EAN del kit relacionado</option>
                                            </>
                                        )}
                                        <option value="code">Código SKU</option>
                                        {isExternalDataSource && datasetSchema.length > 0 && (
                                            <optgroup label="Dataset Externo">
                                                {datasetSchema.map(f => (
                                                    <option key={f.key} value={f.key}>{f.label}</option>
                                                ))}
                                            </optgroup>
                                        )}
                                    </select>

                                    <div>
                                        <Label className="text-xs text-slate-700 font-semibold mb-1 block">Tipo de Barcode</Label>
                                        <select
                                            className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                            value={resolveBarcodeFormat(activeEl)}
                                            onChange={(e) => updateSelectedElements({ barcodeFormat: e.target.value as TemplateElement['barcodeFormat'] })}
                                        >
                                            <option value="ean13">EAN-13</option>
                                            <option value="code128">Code128</option>
                                        </select>
                                    </div>

                                    <div>
                                        <label htmlFor="barcode-font" className="text-xs text-slate-700 font-semibold mb-1 block">Tipografía de los números</label>
                                        <select
                                            id="barcode-font"
                                            className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                            value={resolveBarcodeFont(activeEl.barcodeFontFamily).value}
                                            onChange={(e) => updateSelectedElements({ barcodeFontFamily: resolveBarcodeFont(e.target.value).value })}
                                        >
                                            {BARCODE_FONT_OPTIONS.map(font => (
                                                <option key={font.value} value={font.value}>{font.label}</option>
                                            ))}
                                        </select>
                                        {activeEl.barcodeFontFamily === 'impact' && (
                                            <p className="mt-1 text-[10px] text-slate-500">En equipos sin Impact se usa Titillium Web.</p>
                                        )}
                                    </div>

                                    {resolveBarcodeFormat(activeEl) === 'ean13' && (
                                        <div className="grid grid-cols-2 gap-3">
                                            <div>
                                                <label htmlFor="barcode-digit-size" className="text-xs text-slate-700 font-semibold mb-1 block">Tamaño de los números</label>
                                                <select
                                                    id="barcode-digit-size"
                                                    className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                                    value={resolveEan13DigitSizePercent(activeEl.barcodeDigitSizePercent)}
                                                    onChange={(e) => updateSelectedElements({ barcodeDigitSizePercent: resolveEan13DigitSizePercent(e.target.value) })}
                                                >
                                                    {EAN13_DIGIT_SIZE_OPTIONS_PERCENT.map(size => (
                                                        <option key={size} value={size}>{size} %</option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div>
                                                <label htmlFor="barcode-digit-gap" className="text-xs text-slate-700 font-semibold mb-1 block">Separación de los números</label>
                                                <select
                                                    id="barcode-digit-gap"
                                                    className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                                    value={resolveEan13DigitGapMm(activeEl.barcodeDigitGapMm)}
                                                    onChange={(e) => updateSelectedElements({ barcodeDigitGapMm: resolveEan13DigitGapMm(e.target.value) })}
                                                >
                                                    {EAN13_DIGIT_GAP_OPTIONS_MM.map(gap => (
                                                        <option key={gap} value={gap}>{gap.toLocaleString('es-CO')} mm</option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>
                                    )}

                                    <div>
                                        <Label className="text-xs text-slate-700 font-semibold mb-1 block">Orientación</Label>
                                        <select
                                            className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                            value={activeEl.barcodeOrientation || 'horizontal'}
                                            onChange={(e) => updateSelectedElements({ barcodeOrientation: e.target.value as TemplateElement['barcodeOrientation'] })}
                                        >
                                            <option value="horizontal">Horizontal</option>
                                            <option value="vertical">Vertical</option>
                                        </select>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <Label className="text-[11px] mb-1 block">X (mm)</Label>
                                            <select
                                                className="flex h-8 w-full rounded-md border border-input bg-white px-2 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                                value={String(activeEl.barcodeXDimensionMm ?? 0.33)}
                                                onChange={(e) => updateSelectedElements({ barcodeXDimensionMm: parseFloat(e.target.value) || 0.33 })}
                                            >
                                                <option value="0.33">0.33</option>
                                                <option value="0.495">0.495</option>
                                            </select>
                                        </div>
                                        <div>
                                            <Label className="text-[11px] mb-1 block">Altura (mm)</Label>
                                            <select
                                                className="flex h-8 w-full rounded-md border border-input bg-white px-2 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                                value={String(activeEl.barcodeBarHeightMm ?? 20)}
                                                onChange={(e) => updateSelectedElements({ barcodeBarHeightMm: parseFloat(e.target.value) || 20 })}
                                            >
                                                <option value="10">10</option>
                                                <option value="12.5">12.5</option>
                                                <option value="15">15</option>
                                                <option value="17.5">17.5</option>
                                                <option value="20">20</option>
                                                <option value="22.5">22.5</option>
                                                <option value="25">25</option>
                                            </select>
                                        </div>
                                    </div>

                                    <div>
                                        <Label className="text-[11px] mb-1 block">Quiet Zone (X por lado)</Label>
                                        <Input
                                            type="number"
                                            step="1"
                                            min="0"
                                            className="bg-white h-8"
                                            value={activeEl.barcodeQuietZoneX ?? 10}
                                            onChange={(e) => updateSelectedElements({ barcodeQuietZoneX: parseFloat(e.target.value) || 0 })}
                                        />
                                    </div>
                                </div>
                            )}

                            {activeEl.type === 'document_qr' && (
                                <div className="space-y-3 border border-indigo-100 bg-indigo-50/30 p-3 rounded-lg shadow-sm">
                                    <div>
                                        <Label className="text-xs text-slate-700 font-semibold mb-1 block">Modo del QR</Label>
                                        <select
                                            className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                            value={activeEl.documentQrMode || 'related'}
                                            onChange={(e) => {
                                                const mode = e.target.value as TemplateElement['documentQrMode']
                                                updateSelectedElements({
                                                    documentQrMode: mode,
                                                    documentSlot: mode === 'related'
                                                        ? activeEl.documentSlot || documentSlotOptions[0]?.documentSlot || null
                                                        : activeEl.documentSlot,
                                                    publicSlug: mode === 'fixed'
                                                        ? activeEl.publicSlug || publicDocumentQrOptions[0]?.publicSlug || null
                                                        : activeEl.publicSlug,
                                                })
                                            }}
                                        >
                                            <option value="related">Documento relacionado al producto</option>
                                            <option value="fixed">Documento fijo</option>
                                        </select>
                                    </div>

                                    {(activeEl.documentQrMode || 'related') === 'related' ? (
                                        <div>
                                            <Label className="text-xs text-slate-700 font-semibold mb-1 block">Documento a resolver</Label>
                                            {documentSlotOptions.length > 0 ? (
                                                <select
                                                    className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                                    value={activeEl.documentSlot || documentSlotOptions[0]?.documentSlot || ''}
                                                    onChange={(e) => updateSelectedElements({ documentSlot: e.target.value })}
                                                >
                                                    {documentSlotOptions.map((option) => (
                                                        <option key={option.documentSlot} value={option.documentSlot}>
                                                            {option.documentLabel || option.documentSlot} (/{option.slugPrefix})
                                                        </option>
                                                    ))}
                                                </select>
                                            ) : (
                                                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                                                    Aun no hay documentos publicos aprobados para usar como QR relacionado.
                                                </p>
                                            )}
                                        </div>
                                    ) : (
                                        <div>
                                            <Label className="text-xs text-slate-700 font-semibold mb-1 block">Documento fijo publico</Label>
                                            {publicDocumentQrOptions.length > 0 ? (
                                                <select
                                                    className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                                    value={activeEl.publicSlug || publicDocumentQrOptions[0]?.publicSlug || ''}
                                                    onChange={(e) => updateSelectedElements({ publicSlug: e.target.value })}
                                                >
                                                    {publicDocumentQrOptions.map((option) => (
                                                        <option key={option.publicSlug} value={option.publicSlug}>
                                                            {option.documentLabel || option.publicSlug} - /{option.publicSlug}
                                                        </option>
                                                    ))}
                                                </select>
                                            ) : (
                                                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                                                    Aun no hay documentos publicos aprobados para fijar en el QR.
                                                </p>
                                            )}
                                        </div>
                                    )}

                                    <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                                        <span className="block font-semibold text-slate-700">URL que codifica</span>
                                        {activeDocumentQrPreviewUrl ? (
                                            <span className="mt-1 block break-all font-mono text-[11px] text-indigo-700">
                                                {activeDocumentQrPreviewUrl}
                                            </span>
                                        ) : (
                                            <span className="mt-1 block text-slate-400">
                                                Se resolvera por producto en preview/exportacion; si no aplica, el QR no se imprime.
                                            </span>
                                        )}
                                    </div>
                                </div>
                            )}

                            {activeEl.type === 'rectangle' && (
                                <div className="space-y-3 border-t pt-4 border-slate-200">
                                    <Label className="font-semibold text-xs text-muted-foreground uppercase">Relleno y contorno</Label>
                                    <label className="flex items-center gap-2 text-sm">
                                        <input type="checkbox" checked={activeEl.fillEnabled !== false}
                                            onChange={event => updateSelectedElements({ fillEnabled: event.target.checked })} /> Relleno
                                    </label>
                                    <div className="flex items-center gap-3">
                                        <input id="rectangle-color" type="color" value={activeEl.backgroundColor || '#000000'}
                                            aria-label="Color de relleno" disabled={activeEl.fillEnabled === false}
                                            onChange={event => updateSelectedElements({ backgroundColor: event.target.value })}
                                            className="h-10 w-14 cursor-pointer rounded border border-slate-200 bg-white p-1" />
                                        <span className="text-sm font-mono text-slate-600">{activeEl.backgroundColor || '#000000'}</span>
                                    </div>
                                    <label className="flex items-center gap-2 text-sm">
                                        <input type="checkbox" checked={activeEl.outlineEnabled === true}
                                            onChange={event => updateSelectedElements({ outlineEnabled: event.target.checked })} /> Contorno
                                    </label>
                                    {activeEl.outlineEnabled && (
                                        <div className="grid grid-cols-2 gap-3">
                                            <label className="grid gap-1 text-xs">Color del contorno
                                                <input type="color" value={activeEl.outlineColor || '#000000'}
                                                    onChange={event => updateSelectedElements({ outlineColor: event.target.value })}
                                                    className="h-10 w-14 cursor-pointer rounded border border-slate-200 bg-white p-1" />
                                            </label>
                                            <label className="grid gap-1 text-xs">Grosor (px)
                                                <Input type="number" min="0" step="0.5" value={activeEl.borderWidth ?? 1}
                                                    onChange={event => updateSelectedElements({ borderWidth: Math.max(0, Number(event.target.value) || 0) })} />
                                            </label>
                                            <label className="col-span-2 grid gap-1 text-xs">Estilo del contorno
                                                <select className="h-9 rounded-md border bg-white px-2" value={activeEl.borderStyle || 'solid'}
                                                    onChange={event => {
                                                        const style = event.target.value
                                                        if (style === 'solid' || style === 'dashed' || style === 'dotted') updateSelectedElements({ borderStyle: style })
                                                    }}>
                                                    <option value="solid">Continuo</option><option value="dashed">Discontinuo</option><option value="dotted">Punteado</option>
                                                </select>
                                            </label>
                                        </div>
                                    )}
                                </div>
                            )}

                            {activeEl.type === 'dashed_line' && (
                                <div className="space-y-4 border-t pt-4 border-slate-200">
                                    <Label className="font-semibold text-xs text-muted-foreground uppercase flex items-center">Estilo de Línea</Label>

                                    <div className="grid gap-2">
                                        <Label htmlFor="line-color" className="text-xs">Color de la línea</Label>
                                        <div className="flex items-center gap-3">
                                            <input id="line-color" type="color"
                                                value={/^#[0-9a-f]{6}$/i.test(activeEl.color || '') ? activeEl.color : '#334155'}
                                                onChange={event => updateSelectedElements({ color: event.target.value })}
                                                className="h-10 w-14 cursor-pointer rounded border border-slate-200 bg-white p-1" />
                                            <span className="font-mono text-sm text-slate-600">{activeEl.color || '#334155'}</span>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <Label className="text-[11px] mb-1 block">Grosor (px)</Label>
                                            <Input type="number" className="bg-white h-8" value={activeEl.borderWidth || 2} onChange={(e) => updateSelectedElements({ borderWidth: parseInt(e.target.value) || 1 })} />
                                        </div>
                                        <div>
                                            <Label className="text-[11px] mb-1 block">Estilo</Label>
                                            <select
                                                className="flex h-8 w-full rounded-md border border-input bg-white px-2 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                                value={activeEl.borderStyle || 'solid'}
                                                onChange={(e) => updateSelectedElements({ borderStyle: e.target.value as TemplateElement['borderStyle'] })}
                                            >
                                                <option value="solid">Continua (___)</option>
                                                <option value="dashed">Punteada (- - -)</option>
                                                <option value="dotted">Puntos (. . .)</option>
                                            </select>
                                        </div>
                                    </div>

                                    <div>
                                        <Label className="text-[11px] mb-1 block">Orientación</Label>
                                        <div className="flex gap-1 bg-slate-100 p-1 rounded-md border border-slate-200">
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={(activeEl.lineOrientation || 'horizontal') === 'horizontal' ? 'default' : 'ghost'}
                                                className={cn(
                                                    "h-8 flex-1 shadow-none transition-all text-xs",
                                                    (activeEl.lineOrientation || 'horizontal') === 'horizontal'
                                                        ? "bg-white text-indigo-600 shadow-sm hover:bg-white"
                                                        : "text-slate-500 hover:bg-slate-200"
                                                )}
                                                onClick={() => {
                                                    const current = activeEl.lineOrientation || 'horizontal'
                                                    if (current === 'horizontal') return
                                                    // Swap the element box so the line "rotates" visually, not just the border.
                                                    updateSelectedElements({
                                                        lineOrientation: 'horizontal',
                                                        width: Math.max(activeEl.height, 2),
                                                        height: Math.max(activeEl.width, 2),
                                                    })
                                                }}
                                            >
                                                Horizontal
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={(activeEl.lineOrientation || 'horizontal') === 'vertical' ? 'default' : 'ghost'}
                                                className={cn(
                                                    "h-8 flex-1 shadow-none transition-all text-xs",
                                                    (activeEl.lineOrientation || 'horizontal') === 'vertical'
                                                        ? "bg-white text-indigo-600 shadow-sm hover:bg-white"
                                                        : "text-slate-500 hover:bg-slate-200"
                                                )}
                                                onClick={() => {
                                                    const current = activeEl.lineOrientation || 'horizontal'
                                                    if (current === 'vertical') return
                                                    updateSelectedElements({
                                                        lineOrientation: 'vertical',
                                                        width: Math.max(activeEl.height, 2),
                                                        height: Math.max(activeEl.width, 2),
                                                    })
                                                }}
                                            >
                                                Vertical
                                            </Button>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {isTextElement(activeEl) && (
                                <div className="space-y-2 border-t border-slate-200 pt-3 text-xs text-slate-700">
                                    <div className="flex items-center justify-between gap-2">
                                        Posición vertical
                                        <span className="flex">
                                            <IconButton label="Arriba" active={activeEl.verticalAlign === 'top'} onClick={() => updateSelectedElements({ verticalAlign: 'top' })}><AlignVerticalJustifyStart /></IconButton>
                                            <IconButton label="Centro" active={!activeEl.verticalAlign || activeEl.verticalAlign === 'middle'} onClick={() => updateSelectedElements({ verticalAlign: 'middle' })}><AlignVerticalJustifyCenter /></IconButton>
                                            <IconButton label="Abajo" active={activeEl.verticalAlign === 'bottom'} onClick={() => updateSelectedElements({ verticalAlign: 'bottom' })}><AlignVerticalJustifyEnd /></IconButton>
                                        </span>
                                    </div>

                                    <label className="flex items-center justify-between gap-2">
                                        Rotación
                                        <select className="h-7 w-32 rounded-md border border-slate-200 bg-white px-1.5"
                                            value={activeEl.textRotation || 0}
                                            onChange={e => {
                                                const rotation = Number(e.target.value) as 0 | 90 | 180 | 270
                                                const wasVertical = activeEl.textRotation === 90 || activeEl.textRotation === 270
                                                const isVertical = rotation === 90 || rotation === 270
                                                updateSelectedElements({ textRotation: rotation, ...(wasVertical !== isVertical ? { width: activeEl.height, height: activeEl.width } : {}) })
                                            }}>
                                            <option value={0}>0°</option>
                                            <option value={90}>90°</option>
                                            <option value={180}>180°</option>
                                            <option value={270}>270°</option>
                                        </select>
                                    </label>

                                    <label className="flex items-center justify-between gap-2">
                                        Mayúsculas
                                        <select className="h-7 w-32 rounded-md border border-slate-200 bg-white px-1.5"
                                            value={activeEl.textTransform || 'none'}
                                            onChange={(e) => updateSelectedElements({ textTransform: e.target.value as TemplateElement['textTransform'] })}>
                                            <option value="none">Normal</option>
                                            <option value="uppercase">MAYÚSCULAS</option>
                                            <option value="lowercase">minúsculas</option>
                                            <option value="capitalize">Tipo Título</option>
                                            <option value="sentence">Mayuscula inicial tecnica</option>
                                        </select>
                                    </label>

                                    {secondaryFontFamily && (
                                        <label className="flex items-center justify-between gap-2">
                                            Fuente
                                            <select className="h-7 w-32 rounded-md border border-slate-200 bg-white px-1.5"
                                                value={activeEl.textFontFamily ? secondaryFontFamily : ''}
                                                onChange={e => updateSelectedElements({ textFontFamily: getRegisteredTemplateFont(e.target.value) })}>
                                                <option value="">{templateFontLabel} (principal)</option>
                                                <option value={secondaryFontFamily}>{getTemplateFontLabel(secondaryFontFamily)}</option>
                                            </select>
                                        </label>
                                    )}
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-1.5 border-t border-slate-200 pt-3">
                                {([
                                    { key: 'x', label: 'X', name: 'Distancia desde la izquierda', fallback: 0 },
                                    { key: 'y', label: 'Y', name: 'Distancia desde arriba', fallback: 0 },
                                    { key: 'width', label: 'An', name: 'Ancho total', fallback: 10 },
                                    { key: 'height', label: 'Al', name: 'Alto total', fallback: 10 },
                                ] as const).map(({ key, label, name, fallback }) => (
                                    <label key={key} title={`${name} (mm)`} className="flex h-7 items-center rounded-md border border-slate-200 bg-white pl-2 text-xs">
                                        <span className="w-4 text-slate-500">{label}</span>
                                        <input
                                            type="number"
                                            step="0.5"
                                            aria-label={`${name} en milímetros`}
                                            disabled={activeEl.locked}
                                            className="h-full w-full min-w-0 bg-transparent px-1 text-right outline-none disabled:opacity-50"
                                            value={activeEl[key] / PIXELS_PER_MM}
                                            onChange={(e) => updateSelectedElements({ [key]: Math.round(parseFloat(e.target.value) * PIXELS_PER_MM) || fallback })}
                                        />
                                        <span className="pr-1.5 text-[10px] text-slate-400">mm</span>
                                    </label>
                                ))}
                            </div>
                        </div>
                    ) : selectedIds.length > 1 ? (
                        <div className="text-muted-foreground text-sm text-center py-10 flex flex-col items-center bg-white rounded-lg border border-dashed">
                            <Box className="h-10 w-10 mb-3 text-indigo-400" />
                            <span className="font-semibold text-slate-700">Múltiples elementos</span>
                            <span className="text-xs mt-1 px-4">{selectedIds.length} elementos seleccionados. Usa las herramientas de la barra superior.</span>
                        </div>
                    ) : (
                        <div className="text-muted-foreground text-sm text-center py-10 px-4 flex flex-col items-center gap-3 bg-white rounded-lg border border-dashed opacity-80 hover:opacity-100 transition-opacity">
                            <Move className="h-10 w-10 mb-3 text-slate-300" />
                            <p>Selecciona un elemento en el lienzo para editar sus propiedades.</p>
                            <Button
                                variant="outline"
                                size="sm"
                                className="text-xs font-semibold"
                                onClick={() => setPropertiesPanelTab('template')}
                            >
                                Abrir propiedades de plantilla
                            </Button>
                        </div>
                    )
                    ) : (

                        <div className="space-y-4">
                            <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center">
                                    <FileEdit className="w-4 h-4 text-indigo-600" />
                                </div>
                                <h4 className="font-bold text-slate-800 text-sm">Nombre de Exportación</h4>
                            </div>

                            <div className="space-y-3">
                                <div className="flex flex-col gap-2">
                                    <Input
                                        value={exportFilenameFormat}
                                        onChange={(e) => {
                                            setExportFilenameFormat(e.target.value)
                                            setIsModified(true)
                                        }}
                                        placeholder="Ej: ETIQ_{sku_base}_{final_name_es}"
                                        className="font-mono text-sm h-10"
                                    />
                                    <select
                                        className="w-full h-10 rounded-md border border-input bg-white px-2 py-1 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            if (val) {
                                                setExportFilenameFormat(prev => prev + `{${val}}`)
                                                setIsModified(true)
                                                e.target.value = ""
                                            }
                                        }}
                                        value=""
                                    >
                                        <option value="" disabled>+ Insertar Variable</option>
                                        {isExternalDataSource && datasetSchema.length > 0 ? (
                                            datasetSchema.map(f => (
                                                <option key={f.key} value={f.key}>{f.label}</option>
                                            ))
                                        ) : (
                                            renderVariableOptionGroups(templateVariableGroups)
                                        )}
                                    </select>
                                </div>

                                <Button 
                                    variant="outline" 
                                    size="sm" 
                                    className="w-full h-8 text-xs font-semibold gap-2 border-slate-200 hover:bg-slate-50 transition-colors"
                                    onClick={async () => {
                                        setIsValidating(true);
                                        setValidationResult(null);
                                        try {
                                            const res = await validateExportFilenameLength(
                                                exportFilenameFormat,
                                                dataSource,
                                                isCoreCatalog ? catalogScope : undefined,
                                                isCoreCatalog ? brandScope : undefined,
                                                isCoreCatalog ? privateLabelClientName : undefined,
                                            );
                                            setValidationResult(res);
                                            if (res.success) {
                                                toast.success(`Validación exitosa: ${res.count} registros cumplen.`);
                                            } else {
                                                toast.error(res.error);
                                            }
                                        } finally {
                                            setIsValidating(false);
                                        }
                                    }}
                                    disabled={isValidating}
                                >
                                    {isValidating ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldAlert className="h-3 w-3 text-indigo-500" />}
                                    Verificar largo del nombre
                                </Button>

                                {validationResult && (
                                    <div className={cn(
                                        "p-2 rounded-lg border flex items-start gap-2",
                                        validationResult.success ? "bg-green-50 border-green-100" : "bg-red-50 border-red-100"
                                    )}>
                                        {validationResult.success ? (
                                            <CheckCircle2 className="h-3 w-3 text-green-600 shrink-0 mt-0.5" />
                                        ) : (
                                            <AlertTriangle className="h-3 w-3 text-red-600 shrink-0 mt-0.5" />
                                        )}
                                        <div className="flex-1">
                                            <p className={cn(
                                                "text-[10px] font-bold",
                                                validationResult.success ? "text-green-800" : "text-red-800"
                                            )}>
                                                {validationResult.success ? "Éxito" : "Largo excedido"}
                                            </p>
                                            <p className={cn(
                                                "text-[9px] mt-0.5",
                                                validationResult.success ? "text-green-600" : "text-red-600"
                                            )}>
                                                {validationResult.success 
                                                    ? 'Todos los nombres cumplen.' 
                                                    : validationResult.error}
                                            </p>
                                        </div>
                                    </div>
                                )}

                                <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                                    <p className="text-[9px] text-slate-500 font-medium uppercase mb-1">Previsualización:</p>
                                    <p className="text-[11px] font-mono text-indigo-600 break-all bg-white p-1 rounded border">
                                        {hydrateText(exportFilenameFormat, enrichedData || previewData || { sku_base: 'SKU123', final_name_es: 'NOMBRE_EJEMPLO' })}.pdf
                                    </p>
                                    <p className="text-[9px] text-slate-400 mt-1 italic">
                                        Longitud estimada: <b>{hydrateText(exportFilenameFormat, enrichedData || previewData || { sku_base: 'SKU123', final_name_es: 'NOMBRE_EJEMPLO' }).length}</b> caracteres.
                                    </p>
                                </div>
                            </div>

                            <Label className="font-semibold text-xs text-muted-foreground uppercase flex items-center pt-4">Configuración de Plantilla</Label>
                            
                            <div className="space-y-4 bg-white p-4 rounded-xl border border-indigo-100 shadow-sm">
                                <div>
                                    <Label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase">Nombre de Plantilla</Label>
                                    <Input 
                                        value={templateName} 
                                        onChange={(e) => {
                                            setTemplateName(e.target.value)
                                            setIsModified(true)
                                        }}
                                        className="h-9 text-sm border-indigo-50 focus:border-indigo-200"
                                    />
                                </div>

                                <div>
                                    <Label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase">Salida de Impresion</Label>
                                    <select
                                        className="flex h-9 w-full rounded-md border border-indigo-50 bg-white px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus:border-indigo-200"
                                        value={printTarget}
                                        onChange={(e) => {
                                            const next = normalizePrintTarget(e.target.value)
                                            setPrintTarget(next)
                                            if (next === PRINT_TARGET_3NSTAR && (!mediaWidthMm || !mediaLengthMm)) {
                                                const suggested = suggestThreeNStarMedia(template.width_mm, template.height_mm)
                                                if (suggested) {
                                                    setMediaWidthMm(String(suggested.widthMm))
                                                    setMediaLengthMm(String(suggested.lengthMm))
                                                }
                                                if (!mediaGapMm) setMediaGapMm(String(DEFAULT_MEDIA_GAP_MM))
                                            }
                                            setIsModified(true)
                                        }}
                                    >
                                        <option value={PRINT_TARGET_STANDARD}>Impresion estandar</option>
                                        <option value={PRINT_TARGET_3NSTAR}>Agente 3nStar</option>
                                    </select>

                                    {printTarget === PRINT_TARGET_3NSTAR && (
                                        <div className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                                            <div className="grid grid-cols-3 gap-2">
                                                <div>
                                                    <Label className="text-[10px] font-bold text-slate-500 mb-1 block uppercase">Ancho impresion</Label>
                                                    <Input
                                                        type="number"
                                                        step="0.1"
                                                        value={mediaWidthMm}
                                                        onChange={(e) => {
                                                            setMediaWidthMm(e.target.value)
                                                            setIsModified(true)
                                                        }}
                                                        className="h-8 text-sm bg-white"
                                                    />
                                                </div>
                                                <div>
                                                    <Label className="text-[10px] font-bold text-slate-500 mb-1 block uppercase">Largo impresion</Label>
                                                    <Input
                                                        type="number"
                                                        step="0.1"
                                                        value={mediaLengthMm}
                                                        onChange={(e) => {
                                                            setMediaLengthMm(e.target.value)
                                                            setIsModified(true)
                                                        }}
                                                        className="h-8 text-sm bg-white"
                                                    />
                                                </div>
                                                <div>
                                                    <Label className="text-[10px] font-bold text-slate-500 mb-1 block uppercase">Gap</Label>
                                                    <Input
                                                        type="number"
                                                        step="0.1"
                                                        value={mediaGapMm}
                                                        onChange={(e) => {
                                                            setMediaGapMm(e.target.value)
                                                            setIsModified(true)
                                                        }}
                                                        className="h-8 text-sm bg-white"
                                                    />
                                                </div>
                                            </div>
                                            <div className={cn(
                                                "rounded-md border px-3 py-2 text-[11px] font-semibold",
                                                thermalLayout?.ok ? "border-green-200 bg-green-50 text-green-700" : "border-amber-200 bg-amber-50 text-amber-700"
                                            )}>
                                                {thermalLayout?.message || 'Define el tamano fisico de la etiqueta.'}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div>
                                    <Label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase">Fuente de Datos (Base de Datos)</Label>
                                    <select
                                        className="flex h-9 w-full rounded-md border border-indigo-50 bg-white px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus:border-indigo-200"
                                        value={dataSource}
                                        onChange={(e) => handleDataSourceChange(e.target.value)}
                                    >
                                        <option value="core_firplak">Firplak Core (Catálogo Maestro)</option>
                                        <option value="custom_datasets">Bases de Datos (Genérico)</option>
                                        {!isCoreCatalog && dataSource !== 'custom_datasets' && (
                                            <optgroup label="Legacy (Dataset específico)">
                                                {availableDatasets.map(ds => (
                                                    <option key={ds.id} value={ds.id}>{ds.name}</option>
                                                ))}
                                            </optgroup>
                                        )}
                                    </select>

                                    {isCoreCatalog ? (
                                        <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/30 p-3">
                                            <Label className="mb-1.5 block text-[11px] font-bold uppercase text-slate-500">Alcance del catálogo</Label>
                                            <select
                                                className="flex h-9 w-full rounded-md border border-indigo-50 bg-white px-3 py-1 text-sm shadow-sm transition-colors focus:border-indigo-200 focus-visible:outline-none"
                                                value={catalogScope}
                                                onChange={(event) => {
                                                    setCatalogScope(normalizeCatalogScope(event.target.value))
                                                    setPreviewSearchQuery('')
                                                    setPreviewSearchResults([])
                                                    setIsModified(true)
                                                }}
                                            >
                                                {CATALOG_SCOPE_OPTIONS.map((option) => (
                                                    <option key={option.value} value={option.value}>{option.label}</option>
                                                ))}
                                            </select>
                                            <p className="mt-1.5 text-[10px] leading-tight text-slate-400">
                                                {CATALOG_SCOPE_OPTIONS.find((option) => option.value === catalogScope)?.description}
                                            </p>
                                        </div>
                                    ) : (
                                        <p className="mt-2 text-[10px] leading-tight text-slate-400">
                                            Alcance del catálogo: no aplica para fuentes de datos externas.
                                        </p>
                                    )}

                                    {isCoreCatalog && scopeValidationIssues.length > 0 && (
                                        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                                            <div className="flex items-start gap-2">
                                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                                                <div>
                                                    <p className="text-[11px] font-bold">Hay variables incompatibles con {getCatalogScopeLabel(catalogScope)}.</p>
                                                    <p className="mt-0.5 text-[10px] leading-tight">El guardado queda bloqueado hasta sustituirlas o eliminarlas.</p>
                                                </div>
                                            </div>
                                            <ul className="mt-2 list-disc space-y-1 pl-4 text-[10px] leading-tight">
                                                {scopeValidationIssues.slice(0, 5).map((issue) => (
                                                    <li key={`${issue.variable}:${issue.location}`}>{formatCatalogScopeValidationIssue(issue)}</li>
                                                ))}
                                                {scopeValidationIssues.length > 5 && (
                                                    <li>Y {scopeValidationIssues.length - 5} incompatibilidad(es) adicional(es).</li>
                                                )}
                                            </ul>
                                        </div>
                                    )}

                                    {dataSource === 'custom_datasets' && (
                                        <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/30 p-3">
                                            <div className="flex items-center justify-between gap-3">
                                                <div>
                                                    <p className="text-[11px] font-bold text-slate-700 uppercase">Datasets asociados</p>
                                                    <p className="text-[10px] text-slate-400 leading-tight">
                                                        Solo los sincronizados (verde) aparecerán en <b>/generate</b>.
                                                    </p>
                                                </div>
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    className="h-9 rounded-xl border-indigo-200 bg-white"
                                                    onClick={() => (window.location.href = '/datasets')}
                                                >
                                                    Gestionar en Datasets
                                                </Button>
                                            </div>

                                            <div className="mt-3 space-y-2">
                                                {linkedDatasets.length === 0 ? (
                                                    <p className="text-[11px] text-slate-500">Aún no hay datasets asociados.</p>
                                                ) : (
                                                    linkedDatasets.map((d) => {
                                                        const ok = isSchemaSyncedToTemplate(d.schema_json)
                                                        return (
                                                            <div key={d.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
                                                                <div className="min-w-0">
                                                                    <p className="text-[12px] font-semibold text-slate-800 truncate">{d.name || d.id}</p>
                                                                    <p className="text-[10px] text-slate-400">
                                                                        {d.is_primary ? 'Principal · ' : ''}{ok ? 'Sincronizado' : 'No sincronizado'}
                                                                    </p>
                                                                </div>
                                                                <span className={cn('inline-flex h-2.5 w-2.5 rounded-full', ok ? 'bg-green-500' : 'bg-red-500')} />
                                                            </div>
                                                        )
                                                    })
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {isCoreCatalog && (
                                        <div className="mt-4">
                                            <Label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase">Alcance de Marca</Label>
                                            <select
                                                className="flex h-9 w-full rounded-md border border-indigo-50 bg-white px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus:border-indigo-200"
                                                value={brandScope}
                                                onChange={(e) => {
                                                    const next = (e.target.value as TemplateBrandScope) || 'firplak'
                                                    setBrandScope(next)
                                                    if (next === 'firplak') setPrivateLabelClientName('')
                                                    setIsModified(true)
                                                }}
                                            >
                                                <option value="firplak">Firplak</option>
                                                <option value="private_label">Marca Propia (Cliente)</option>
                                            </select>
                                        </div>
                                    )}

                                    {isCoreCatalog && brandScope === 'private_label' && (
                                        <div className="mt-4">
                                            <Label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase">Cliente Marca Propia</Label>
                                            <select
                                                className="flex h-9 w-full rounded-md border border-indigo-50 bg-white px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus:border-indigo-200"
                                                value={privateLabelClientName}
                                                onChange={(e) => {
                                                    setPrivateLabelClientName(e.target.value)
                                                    setIsModified(true)
                                                }}
                                            >
                                                <option value="" disabled>-- Selecciona un cliente --</option>
                                                {availableClients.map((c) => (
                                                    <option key={c.id || c.name} value={c.name}>{c.name}</option>
                                                ))}
                                            </select>
                                            <p className="text-[10px] text-slate-400 mt-1.5 leading-tight">
                                                Solo se mostrarán productos cuyo <code className="font-mono">resolved_private_label_client_name</code> coincida exactamente (sin importar mayúsculas).
                                            </p>
                                        </div>
                                    )}

                                    <p className="text-[10px] text-slate-400 mt-1.5 leading-tight">
                                        Cambiar la fuente de datos actualizará las variables disponibles y la previsualización.
                                    </p>
                                </div>
                            </div>
                            
                            <div className="space-y-3">
                                <Label className="text-xs font-bold text-slate-700">Tipografía</Label>
                                <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                                    <div>
                                        <Label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase">Fuente principal</Label>
                                        <select
                                            className="flex h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus:border-indigo-200"
                                            value={templateFontFamily}
                                            onChange={(e) => {
                                                setTemplateFontFamily(normalizeTemplateFontFamily(e.target.value))
                                                setIsModified(true)
                                            }}
                                        >
                                            {TEMPLATE_FONT_OPTIONS.filter(option => option.value !== secondaryFontFamily).map((option) => (
                                                <option key={option.value} value={option.value}>
                                                    {option.label}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <label className="block space-y-1 text-xs font-semibold text-slate-500">
                                        <span>Fuente secundaria</span>
                                        <select className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
                                            value={secondaryFontFamily ?? ''}
                                            onChange={e => {
                                                setSecondaryFontFamily(getRegisteredTemplateFont(e.target.value))
                                                setIsModified(true)
                                            }}>
                                            <option value="">Sin fuente secundaria</option>
                                            {TEMPLATE_FONT_OPTIONS.filter(option => option.value !== templateFontFamily).map(option => (
                                                <option key={option.value} value={option.value}>{option.label}</option>
                                            ))}
                                        </select>
                                    </label>

                                    <div className="rounded-lg border border-dashed border-indigo-200 bg-indigo-50/50 p-3">
                                        <p className="text-[10px] font-semibold uppercase tracking-wide text-indigo-500 mb-1">
                                            Vista previa
                                        </p>
                                        <p
                                            className="text-sm text-slate-700"
                                            style={{ fontFamily: effectiveTemplateFontFamily }}
                                        >
                                            {templateFontLabel}: ABCDEFG abcdefg 1234567890
                                        </p>
                                    </div>

                                    <p className="text-[10px] text-slate-400 leading-tight">
                                        Los cuadros usan la fuente principal por defecto. Selecciona un cuadro para asignarle la secundaria.
                                    </p>
                                </div>
                            </div>

                            <div className="flex flex-col gap-3">
                                <Label className="text-xs font-bold text-slate-700">Formatos de Exportación Permitidos</Label>
                                <div className="flex gap-2">
                                    {(['pdf', 'jpg'] as const).map(fmt => (
                                        <button
                                            key={fmt}
                                            onClick={() => {
                                                const newFormats = exportFormats.includes(fmt)
                                                    ? exportFormats.filter(f => f !== fmt)
                                                    : [...exportFormats, fmt]
                                                if (newFormats.length > 0) {
                                                    setExportFormats(newFormats)
                                                    setIsModified(true)
                                                } else {
                                                    toast.error("Debes permitir al menos un formato")
                                                }
                                            }}
                                            className={`flex-1 py-2 px-3 text-xs font-bold rounded-md border transition-all ${
                                                exportFormats.includes(fmt)
                                                ? 'bg-indigo-600 border-indigo-600 text-white shadow-md'
                                                : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
                                            }`}
                                        >
                                            {fmt.toUpperCase()}
                                        </button>
                                    ))}
                                </div>
                                <p className="text-[10px] text-slate-400">
                                    Define qué formatos podrán elegir los usuarios al exportar productos con esta plantilla.
                                </p>
                            </div>
                        </div>
                    )}
                    </div>
                </Card>
            </div>

            {/* Exit Warning Dialog */}
            <Dialog open={showExitDialog} onOpenChange={(open) => {
                if (!open) {
                    setShowExitDialog(false)
                    setPendingHref(null)
                }
            }}>
                <DialogContent className="sm:max-w-xl">
                    <DialogHeader>
                        <DialogTitle>¡Cuidado! Tienes cambios sin guardar</DialogTitle>
                        <DialogDescription className="pt-2">
                            Si sales ahora de la edición de la plantilla, perderás las modificaciones recientes que no has guardado. ¿Qué deseas hacer?
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className="mt-2 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <Button variant="outline" className="w-full whitespace-nowrap sm:flex-1" onClick={() => setShowExitDialog(false)}>
                            Cancelar la acción
                        </Button>
                        <Button variant="destructive" className="w-full whitespace-nowrap sm:flex-1" onClick={handleExitWithoutSaving}>
                            Sí, salir sin guardar
                        </Button>
                        <Button variant="default" className="w-full whitespace-nowrap sm:flex-1" onClick={handleExitAndSave} disabled={isSaving}>
                            {isSaving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                            Guardar y seguir
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

        </div>
    )
}
