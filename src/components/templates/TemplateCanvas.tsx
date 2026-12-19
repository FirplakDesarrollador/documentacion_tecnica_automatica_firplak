'use client'

import React, { useState, useRef, useEffect, MouseEvent, useCallback, useMemo } from 'react'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Save, Type, Image as ImageIcon, Box, Move, AlignLeft, AlignCenter, AlignRight, Loader2, Eye, EyeOff, Minus, AlignHorizontalSpaceAround, AlignVerticalSpaceAround, AlignHorizontalJustifyStart, AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignHorizontalJustifyCenter, AlignVerticalJustifyEnd, AlignHorizontalDistributeCenter, AlignVerticalDistributeCenter, Undo2, Redo2, Copy, Trash2, Shuffle, RotateCcw, LayoutGrid, Combine, FileEdit, AlertTriangle, CheckCircle2, ShieldAlert, ZoomIn, ZoomOut, Ruler, QrCode, Search, X } from 'lucide-react'
import { toast } from 'sonner'
import { updateTemplate, getPreviewProduct, getRandomPreviewProduct, validateExportFilenameLength, getTemplateLinkedDatasetsAction, getPublicDocumentQrOptionsAction, resolvePublicDocumentUrlsForProductAction } from '@/app/templates/actions'
import {
    getRandomTemplatePreviewTarget,
    getTemplatePreviewBase,
    getTemplatePreviewTarget,
    searchTemplatePreviewTargets,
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
type PropertiesPanelTab = 'element' | 'template'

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


const MAX_HISTORY = 10
const MIN_CANVAS_ZOOM = 0.25
const MAX_CANVAS_ZOOM = 1.5
const CANVAS_ZOOM_STEP = 0.25
const WORKBENCH_PADDING_PX = 32
const PRINT_SAFE_MARGIN_MM = 5

const FONT_WEIGHT_OPTIONS = [
    { value: '300', label: 'Light' },
    { value: 'normal', label: 'Normal' },
    { value: '500', label: 'Semi B' },
    { value: 'bold', label: 'Bold' },
    { value: '900', label: 'Black' },
] as const

function normalizeEditorFontWeight(weight?: string | null): string {
    const normalized = String(weight || '').trim().toLowerCase()
    const numericWeight = Number.parseInt(normalized, 10)

    if (normalized === '300' || numericWeight === 300) return '300'
    if (normalized === '400' || normalized === 'normal' || numericWeight === 400) return 'normal'
    if (normalized === '500' || numericWeight === 500) return '500'
    if (normalized === '900' || normalized === 'black' || numericWeight >= 900) return '900'
    if (normalized === 'bold' || numericWeight >= 600) return 'bold'

    return 'normal'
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

type MutableStyle = CSSStyleDeclaration & Record<string, string>

function setStyleValue(style: CSSStyleDeclaration, prop: string, value: string) {
    (style as MutableStyle)[prop] = value
}

function clearStyleValue(style: CSSStyleDeclaration, prop: string) {
    (style as MutableStyle)[prop] = ''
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

        // Delay mínimo para permitir que el DOM se asiente antes de medir
        const timer = setTimeout(checkOverflow, 30)
        return () => clearTimeout(timer)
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


function RichTextEditor({
    content,
    onChange,
    isExternalDataSource = false,
    datasetSchema = [],
    variableGroups = [],
}: {
    content: string,
    onChange: (val: string) => void,
    isExternalDataSource?: boolean,
    datasetSchema?: FieldDef[],
    variableGroups?: VariableOptionGroup[],
}) {
    const editorRef = useRef<HTMLDivElement>(null);
    const lastRangeRef = useRef<Range | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const lineHeightRef = useRef<HTMLInputElement>(null);
    const letterSpacingRef = useRef<HTMLInputElement>(null);
    const [isInputFocused, setIsInputFocused] = useState(false);
    const [currentWeight, setCurrentWeight] = useState('normal');

    // Initial load only if empty
    useEffect(() => {
        if (editorRef.current && content && editorRef.current.innerHTML !== content) {
            editorRef.current.innerHTML = content;
        }
    }, [content]);

    // Update input value when selection changes
    useEffect(() => {
        const handleSelectionChange = () => {
            if (editorRef.current && window.getSelection()?.rangeCount && editorRef.current.contains(window.getSelection()?.anchorNode || null)) {
                const selection = window.getSelection();
                if (!selection || selection.rangeCount === 0) return;
                let node = selection.anchorNode;
                if (node?.nodeType === 3) node = node.parentNode;
                const element = node as HTMLElement;
                const style = window.getComputedStyle(element);

                // Update Font Size Input
                if (!isInputFocused && inputRef.current) {
                    const currentPx = parseFloat(style.fontSize);
                    const currentPt = Math.round(currentPx * 0.75 * 2) / 2;
                    inputRef.current.value = currentPt.toString();
                }

                // Update Line Height Input
                if (lineHeightRef.current && !isInputFocused) {
                    const style = window.getComputedStyle(element);
                    const lh = style.lineHeight;
                    let val = 1.2;
                    if (lh === 'normal') val = 1.2;
                    else if (lh.includes('px')) val = Math.round((parseFloat(lh) / parseFloat(style.fontSize)) * 100) / 100;
                    else val = parseFloat(lh);

                    // SEARCH FOR data-lh (high precision)
                    let el: HTMLElement | null = element;
                    while (el && el !== editorRef.current) {
                        const saved = el.getAttribute('data-lh');
                        if (saved) { val = parseFloat(saved); break; }
                        el = el.parentElement;
                    }
                    lineHeightRef.current.value = (!isNaN(val) ? val.toFixed(2) : '1.20');
                }

                // Update Letter Spacing Input
                if (letterSpacingRef.current && !isInputFocused) {
                    const style = window.getComputedStyle(element);
                    const ls = style.letterSpacing;
                    let ratio = 0;
                    if (ls !== 'normal' && ls !== '0px') {
                        const px = parseFloat(ls);
                        const fs = parseFloat(style.fontSize);
                        ratio = (!isNaN(px) && !isNaN(fs) && fs > 0) ? Math.round((px / fs) * 100) / 100 : 0;
                    }

                    // SEARCH FOR data-ls (high precision)
                    let el: HTMLElement | null = element;
                    while (el && el !== editorRef.current) {
                        const saved = el.getAttribute('data-ls');
                        if (saved) { ratio = parseFloat(saved); break; }
                        el = el.parentElement;
                    }
                    letterSpacingRef.current.value = (!isNaN(ratio) ? ratio.toFixed(2) : '0.00');
                }

                // Update Weight State
                setCurrentWeight(normalizeEditorFontWeight(style.fontWeight));
            }
        };

        document.addEventListener('selectionchange', handleSelectionChange);
        return () => document.removeEventListener('selectionchange', handleSelectionChange);
    }, [isInputFocused]);

    const execCommand = (command: string, e: React.MouseEvent) => {
        e.preventDefault();
        document.execCommand(command, false, undefined);
        editorRef.current?.focus();
        if (editorRef.current) onChange(editorRef.current.innerHTML);
    };

    const handleInput = () => {
        if (editorRef.current) {
            onChange(editorRef.current.innerHTML);
        }
    };

    const getSelectionLh = () => {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0 || !editorRef.current) return 1.2;
        let node = selection.anchorNode;
        if (node?.nodeType === 3) node = node.parentNode;
        
        // Search for data-lh in hierarchy (higher precision source)
        let el = node as HTMLElement;
        while (el && el !== editorRef.current) {
            const dLh = el.getAttribute('data-lh');
            if (dLh) return parseFloat(dLh);
            el = el.parentElement as HTMLElement;
        }

        const style = window.getComputedStyle(node as HTMLElement);
        const lh = style.lineHeight;
        if (lh === 'normal') return 1.2;
        if (lh.includes('px')) return parseFloat(lh) / parseFloat(style.fontSize);
        return parseFloat(lh) || 1.2;
    };

    const getSelectionLs = () => {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0 || !editorRef.current) return 0;
        let node = selection.anchorNode;
        if (node?.nodeType === 3) node = node.parentNode;
        let block = node as HTMLElement;
        
        while (block && block !== editorRef.current) {
            const saved = block.getAttribute('data-ls');
            if (saved !== null) return parseFloat(saved);
            const d = window.getComputedStyle(block).display;
            if (d === 'block' || block.tagName === 'DIV' || block.tagName === 'P') break;
            block = block.parentElement as HTMLElement;
        }

        if (!block) return 0;
        const style = window.getComputedStyle(block);
        const ls = style.letterSpacing;
        if (ls === 'normal' || ls === '0px') return 0;
        const px = parseFloat(ls);
        const fs = parseFloat(style.fontSize);
        return (!isNaN(px) && !isNaN(fs) && fs > 0) ? Math.round((px / fs) * 100) / 100 : 0;
    };

    const applyLetterSpacing = (lsEm: number) => {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0 || !editorRef.current) return;
        
        // Find all blocks in selection
        const allBlocks = Array.from(editorRef.current.querySelectorAll('div, p'))
            .filter(node => selection.containsNode(node, true));

        if (allBlocks.length > 0) {
            allBlocks.forEach(b => {
                const el = b as HTMLElement;
                if (lsEm === 0) {
                    el.style.letterSpacing = '';
                    el.removeAttribute('data-ls');
                } else {
                    el.style.letterSpacing = `${lsEm}em`;
                    el.setAttribute('data-ls', lsEm.toString());
                }
            });
        } else {
            // Apply to nearest block (fallback)
            let node = selection.anchorNode;
            if (node?.nodeType === 3) node = node.parentNode;
            let block = node as HTMLElement;
            
            let targetBlock: HTMLElement | null = null;
            while (block && block !== editorRef.current) {
                const d = window.getComputedStyle(block).display;
                if (d === 'block' || block.tagName === 'DIV' || block.tagName === 'P') {
                    targetBlock = block;
                    break;
                }
                block = block.parentElement as HTMLElement;
            }

            if (!targetBlock && editorRef.current) {
                document.execCommand('formatBlock', false, 'div');
                const newSel = window.getSelection();
                let n = newSel?.anchorNode;
                if (n?.nodeType === 3) n = n.parentNode;
                targetBlock = n as HTMLElement;
            }

            if (targetBlock) {
                if (lsEm === 0) {
                    targetBlock.style.letterSpacing = '';
                    targetBlock.removeAttribute('data-ls');
                } else {
                    targetBlock.style.letterSpacing = `${lsEm}em`;
                    targetBlock.setAttribute('data-ls', lsEm.toString());
                }
            }
        }
        
        if (editorRef.current) onChange(editorRef.current.innerHTML);
    };

    const saveSelection = () => {
        const selection = window.getSelection();
        if (selection && selection.rangeCount > 0 && editorRef.current?.contains(selection.anchorNode)) {
            lastRangeRef.current = selection.getRangeAt(0);
        }
    };

    const insertVariable = (variable: string) => {
        if (editorRef.current) {
            const selection = window.getSelection();
            if (!selection) return;

            if (lastRangeRef.current) {
                selection.removeAllRanges();
                selection.addRange(lastRangeRef.current);
            } else {
                editorRef.current.focus();
                const range = document.createRange();
                range.selectNodeContents(editorRef.current);
                range.collapse(false);
                selection.removeAllRanges();
                selection.addRange(range);
            }

            const range = selection.getRangeAt(0);
            range.deleteContents();

            // Create variable span
            const span = document.createElement('span');
            span.className = 'technical-variable';
            span.setAttribute('data-variable', variable);
            span.textContent = `{${variable}}`;
            span.style.cssText = 'color:inherit; font-weight:inherit; font-size:inherit; font-family:inherit; user-select:all; display:inline !important; white-space:pre-wrap; vertical-align:baseline; margin:0 1px;';

            // Insert with zero-width spaces to fix cursor issues
            const before = document.createTextNode('\u200B');
            const after = document.createTextNode('\u200B');

            range.insertNode(after);
            range.insertNode(span);
            range.insertNode(before);

            // Move cursor to the position after the second ZWS
            range.setStartAfter(after);
            range.setEndAfter(after);
            selection.removeAllRanges();
            selection.addRange(range);

            onChange(editorRef.current.innerHTML);
            lastRangeRef.current = range;
        }
    };

    const applyInlineStyle = (prop: string, value: string) => {
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount || !editorRef.current) return;
        const range = sel.getRangeAt(0);
        if (range.collapsed) {
            let node = sel.anchorNode;
            if (node?.nodeType === 3) node = node.parentNode;
            const el = node as HTMLElement;
            if (el && el !== editorRef.current) {
                setStyleValue(el.style, prop, value)
                onChange(editorRef.current.innerHTML);
            }
            return;
        }
        const cloned = range.cloneContents();
        cloned.querySelectorAll('*').forEach(el => {
            clearStyleValue((el as HTMLElement).style, prop)
        });
        const wrapper = document.createElement('span');
        setStyleValue(wrapper.style, prop, value)
        wrapper.appendChild(cloned);
        editorRef.current.focus();
        range.deleteContents();
        range.insertNode(wrapper);
        const newRange = document.createRange();
        newRange.selectNodeContents(wrapper);
        sel.removeAllRanges();
        sel.addRange(newRange);
        onChange(editorRef.current.innerHTML);
    }

    const applyLineHeight = (value: string) => {
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount || !editorRef.current) return;
        editorRef.current.focus();
        let node = sel.anchorNode;
        if (node?.nodeType === 3) node = node.parentNode;
        let block = node as HTMLElement;
        while (block && block !== editorRef.current) {
            const d = window.getComputedStyle(block).display;
            if (d === 'block' || block.tagName === 'DIV' || block.tagName === 'P') {
                block.style.lineHeight = value;
                block.setAttribute('data-lh', value);
                onChange(editorRef.current.innerHTML);
                return;
            }
            block = block.parentElement as HTMLElement;
        }
    }

    return (
        <div className="flex flex-col border border-input rounded-md overflow-hidden bg-white focus-within:ring-1 focus-within:ring-ring">
            <div className="flex flex-wrap items-center gap-1 border-b bg-slate-50 p-1">
                <div className="flex shrink-0 items-center gap-1">
                <Button variant="ghost" size="icon-sm" className="h-6 w-6" onMouseDown={(e) => execCommand('bold', e)} title="Negrita">
                    <b>B</b>
                </Button>
                <Button variant="ghost" size="icon-sm" className="h-6 w-6" onMouseDown={(e) => execCommand('italic', e)} title="Cursiva">
                    <i>I</i>
                </Button>
                <Button variant="ghost" size="icon-sm" className="h-6 w-6" onMouseDown={(e) => execCommand('underline', e)} title="Subrayado">
                    <u>U</u>
                </Button>
                <Button variant="ghost" size="icon-sm" className="h-6 w-6" onMouseDown={(e) => execCommand('removeFormat', e)} title="Borrar Formato">
                    <Trash2 className="h-3 w-3 text-slate-400" />
                </Button>
                
                <div className="h-4 w-px bg-slate-300 mx-1" />

                {/* Font Weight Selector */}
                <select 
                    className="h-6 text-[10px] rounded border bg-white px-1 outline-none font-medium"
                    value={currentWeight}
                    onChange={(e) => {
                        const weight = e.target.value;
                        setCurrentWeight(weight);
                        applyInlineStyle('fontWeight', weight);
                    }}
                >
                    {FONT_WEIGHT_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                            {option.label}
                        </option>
                    ))}
                </select>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                <div className="flex items-center bg-white border rounded">
                    <Button 
                        variant="ghost" 
                        size="icon-sm" 
                        className="h-6 w-6 rounded-none border-r"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            const adjust = (val: number) => {
                                let currentPt = 10.5;
                                if (inputRef.current && inputRef.current.value) {
                                    currentPt = parseFloat(inputRef.current.value);
                                }
                                const newSize = Math.max(6, Math.min(100, currentPt + val));
                                if (inputRef.current) inputRef.current.value = newSize.toString();
                                applyInlineStyle('fontSize', `${newSize}pt`);
                            };

                            adjust(-0.5);
                            const interval = setInterval(() => adjust(-0.5), 150);
                            const stop = () => {
                                clearInterval(interval);
                                window.removeEventListener('mouseup', stop);
                            };
                            window.addEventListener('mouseup', stop);
                        }}
                    >
                        -
                    </Button>
                    <input 
                        ref={inputRef}
                        type="text" 
                        className="h-6 w-10 text-[10px] text-center outline-none bg-transparent"
                        placeholder="Size"
                        onFocus={() => setIsInputFocused(true)}
                        onBlur={(e) => {
                            setIsInputFocused(false);
                            const val = (e.target as HTMLInputElement).value;
                            if (val) {
                                const newSize = parseFloat(val);
                                if (!isNaN(newSize)) {
                                    if (inputRef.current) inputRef.current.value = newSize.toString();
                                    applyInlineStyle('fontSize', `${Math.max(6, Math.min(100, newSize))}pt`);
                                }
                            }
                        }}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                (e.target as HTMLInputElement).blur();
                            }
                        }}
                    />
                    <Button 
                        variant="ghost" 
                        size="icon-sm" 
                        className="h-6 w-6 rounded-none border-l"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            const adjust = (val: number) => {
                                let currentPt = 10.5;
                                if (inputRef.current && inputRef.current.value) {
                                    currentPt = parseFloat(inputRef.current.value);
                                }
                                const newSize = Math.max(6, Math.min(100, currentPt + val));
                                if (inputRef.current) inputRef.current.value = newSize.toString();
                                applyInlineStyle('fontSize', `${newSize}pt`);
                            };

                            adjust(0.5);
                            const interval = setInterval(() => adjust(0.5), 150);
                            const stop = () => {
                                clearInterval(interval);
                                window.removeEventListener('mouseup', stop);
                            };
                            window.addEventListener('mouseup', stop);
                        }}
                    >
                        +
                    </Button>
                </div>

                <div className="h-4 w-px bg-slate-300 mx-1" />

                {/* Line Height Control */}
                <div className="flex items-center bg-white border rounded">
                    <Button 
                        variant="ghost" 
                        size="icon-sm" 
                        className="h-6 w-6 rounded-none border-r"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            let startVal = getSelectionLh();
                            const adjust = (val: number) => {
                                startVal = Math.round(Math.max(0.4, Math.min(3.0, startVal + val)) * 100) / 100;
                                if (lineHeightRef.current) lineHeightRef.current.value = startVal.toFixed(2);
                                applyLineHeight(startVal.toString());
                            };

                            adjust(-0.05);
                            const interval = setInterval(() => adjust(-0.05), 150);
                            const stop = () => {
                                clearInterval(interval);
                                window.removeEventListener('mouseup', stop);
                            };
                            window.addEventListener('mouseup', stop);
                        }}
                    >
                        -
                    </Button>
                    <input 
                        ref={lineHeightRef}
                        type="text" 
                        className="h-6 w-8 text-[10px] text-center outline-none bg-transparent"
                        placeholder="1.2"
                        onFocus={() => setIsInputFocused(true)}
                        onBlur={(e) => {
                            setIsInputFocused(false);
                            const val = (e.target as HTMLInputElement).value;
                            if (val) {
                                applyLineHeight(val);
                            }
                        }}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                (e.target as HTMLInputElement).blur();
                            }
                        }}
                    />
                    <Button 
                        variant="ghost" 
                        size="icon-sm" 
                        className="h-6 w-6 rounded-none border-l"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            let startVal = getSelectionLh();
                            const adjust = (val: number) => {
                                startVal = Math.round(Math.max(0.4, Math.min(3.0, startVal + val)) * 100) / 100;
                                if (lineHeightRef.current) lineHeightRef.current.value = startVal.toFixed(2);
                                applyLineHeight(startVal.toString());
                            };

                            adjust(0.05);
                            const interval = setInterval(() => adjust(0.05), 150);
                            const stop = () => {
                                clearInterval(interval);
                                window.removeEventListener('mouseup', stop);
                            };
                            window.addEventListener('mouseup', stop);
                        }}
                    >
                        +
                    </Button>
                </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                {/* Alignment buttons */}
                <Button variant="ghost" size="icon-sm" className="h-6 w-6" onMouseDown={(e) => execCommand('justifyLeft', e)} title="Alinear izquierda">
                    <AlignLeft className="h-3 w-3" />
                </Button>
                <Button variant="ghost" size="icon-sm" className="h-6 w-6" onMouseDown={(e) => execCommand('justifyCenter', e)} title="Centrar">
                    <AlignCenter className="h-3 w-3" />
                </Button>
                <Button variant="ghost" size="icon-sm" className="h-6 w-6" onMouseDown={(e) => execCommand('justifyRight', e)} title="Alinear derecha">
                    <AlignRight className="h-3 w-3" />
                </Button>

                <div className="h-4 w-px bg-slate-300 mx-1" />

                {/* Letter Spacing (Kerning) stepper */}
                <span className="text-[9px] text-slate-400 font-medium select-none">LS</span>
                <div className="flex items-center bg-white border rounded">
                    <Button variant="ghost" size="icon-sm" className="h-6 w-6 rounded-none border-r"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            editorRef.current?.focus();
                            let startVal = getSelectionLs();
                            const adjust = (v: number) => {
                                startVal = Math.round((startVal + v) * 100) / 100;
                                if (letterSpacingRef.current) letterSpacingRef.current.value = startVal.toString();
                                applyLetterSpacing(startVal);
                            };
                            adjust(-0.01);
                            const iv = setInterval(() => adjust(-0.01), 100);
                            const stop = () => { clearInterval(iv); window.removeEventListener('mouseup', stop); };
                            window.addEventListener('mouseup', stop);
                        }}
                    >-</Button>
                    <input
                        ref={letterSpacingRef}
                        type="text"
                        className="h-6 w-10 text-[10px] text-center outline-none bg-transparent"
                        placeholder="0em"
                        onFocus={() => setIsInputFocused(true)}
                        onBlur={(e) => {
                            setIsInputFocused(false);
                            const v = parseFloat(e.target.value);
                            if (!isNaN(v)) applyLetterSpacing(v);
                        }}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                    />
                    <Button variant="ghost" size="icon-sm" className="h-6 w-6 rounded-none border-l"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            editorRef.current?.focus();
                            let startVal = getSelectionLs();
                            const adjust = (v: number) => {
                                startVal = Math.round((startVal + v) * 100) / 100;
                                if (letterSpacingRef.current) letterSpacingRef.current.value = startVal.toString();
                                applyLetterSpacing(startVal);
                            };
                            adjust(0.01);
                            const iv = setInterval(() => adjust(0.01), 100);
                            const stop = () => { clearInterval(iv); window.removeEventListener('mouseup', stop); };
                            window.addEventListener('mouseup', stop);
                        }}
                    >+</Button>
                </div>
                </div>


                <select
                    className="h-6 min-w-32 flex-1 basis-32 cursor-pointer rounded border bg-slate-100 px-1 text-[10px] outline-none hover:bg-slate-200"
                    defaultValue=""
                    onFocus={saveSelection}
                    onMouseEnter={saveSelection}
                    onMouseDown={saveSelection}
                    onChange={(e) => {
                        insertVariable(e.target.value);
                        e.target.value = "";
                    }}
                >
                    <option value="" disabled>+ Variable</option>
                    {isExternalDataSource && datasetSchema.length > 0 ? (
                        <>
                        <optgroup label="Dataset Externo">
                            {datasetSchema.map(f => (
                                <option key={f.key} value={f.key}>{f.label}</option>
                            ))}
                        </optgroup>
                        {renderVariableOptionGroups([PRINT_RUNTIME_VARIABLE_GROUP])}
                        </>
                    ) : variableGroups.length > 0 ? (
                        renderVariableOptionGroups(variableGroups)
                    ) : (
                        <>
                        <optgroup label="Producto">
                            <option value="sku_base">SKU base</option>
                            <option value="sku_complete">SKU completo</option>
                            <option value="final_name_es">Nombre (ES)</option>
                            <option value="final_name_en">Nombre (EN)</option>
                            <option value="technical_description_es">Descripción Técnica (ES)</option>
                            <option value="technical_description_en">Descripción Técnica (EN)</option>
                            <option value="color_code">Código color</option>
                            <option value="name_color_sap">Nombre color</option>
                            <option value="use_destination">Uso (Designación)</option>
                            <option value="zone_home">Zona Firplak</option>
                            <option value="carb2">Certificación CARB2</option>
                        </optgroup>
                        <optgroup label="Medidas">
                            <option value="width_cm">Ancho (cm)</option>
                            <option value="height_cm">Alto (cm)</option>
                            <option value="depth_cm">Fondo (cm)</option>
                            <option value="width_in">Ancho (in)</option>
                            <option value="height_in">Alto (in)</option>
                            <option value="depth_in">Fondo (in)</option>
                        </optgroup>
                        {renderVariableOptionGroups([PRINT_RUNTIME_VARIABLE_GROUP])}
                        <optgroup label="Otros">
                            <option value="commercial_measure">Medida Comercial</option>
                            <option value="weight_kg">Peso (kg)</option>
                            <option value="weight_lb">Peso (lb)</option>
                            <option value="line">Línea</option>
                        </optgroup>
                        </>
                    )}
                    {/* NOTE: Icon variables removed from text — use 'Icono Variable' element type instead */}
                </select>
            </div>
            <div
                ref={editorRef}
                contentEditable
                onInput={handleInput}
                onMouseUp={saveSelection}
                onKeyUp={saveSelection}
                onFocus={saveSelection}
                onBlur={saveSelection}
                className="min-h-20 p-2 text-sm outline-none"
                style={{ direction: 'ltr', whiteSpace: 'pre-wrap' }}
            />
        </div>
    )
}

/**
 * CaptionEditor — mini rich-text editor scoped to dynamic_image captions.
 * Same toolbar as RichTextEditor (Bold, Italic, Weight, Size, Line Height)
 * but without the variable insertion selector.
 * Backward-compatible: if caption is plain text with \n it converts to <br> on mount.
 */
function CaptionEditor({ content, onChange }: { content: string, onChange: (val: string) => void }) {
    const editorRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const lineHeightRef = useRef<HTMLInputElement>(null);
    const letterSpacingRef = useRef<HTMLInputElement>(null);
    const [isInputFocused, setIsInputFocused] = useState(false);
    const [currentWeight, setCurrentWeight] = useState('normal');

    useEffect(() => {
        if (editorRef.current) {
            const html = content.includes('<')
                ? content                        // Already HTML — load as-is
                : content.replace(/\n/g, '<br>') // Plain text — convert newlines
            if (editorRef.current.innerHTML !== html) {
                editorRef.current.innerHTML = html
            }
        }
    }, [content]);

    // Sync toolbar state with selection
    useEffect(() => {
        const handleSelectionChange = () => {
            if (editorRef.current && window.getSelection()?.rangeCount && editorRef.current.contains(window.getSelection()?.anchorNode || null)) {
                const selection = window.getSelection();
                if (!selection || selection.rangeCount === 0) return;
                let node = selection.anchorNode;
                if (node?.nodeType === 3) node = node.parentNode;
                const element = node as HTMLElement;
                const style = window.getComputedStyle(element);

                if (!isInputFocused && inputRef.current) {
                    const currentPx = parseFloat(style.fontSize);
                    const currentPt = Math.round(currentPx * 0.75 * 2) / 2;
                    inputRef.current.value = currentPt.toString();
                }
                if (lineHeightRef.current && document.activeElement !== lineHeightRef.current) {
                    const style = window.getComputedStyle(element);
                    const lh = style.lineHeight;
                    let val = 1.2;
                    if (lh === 'normal') val = 1.2;
                    else if (lh.includes('px')) val = Math.round((parseFloat(lh) / parseFloat(style.fontSize)) * 100) / 100;
                    else val = parseFloat(lh);

                    // SEARCH FOR data-lh (high precision)
                    let el: HTMLElement | null = element;
                    while (el && el !== editorRef.current) {
                        const saved = el.getAttribute('data-lh');
                        if (saved) { val = parseFloat(saved); break; }
                        el = el.parentElement;
                    }
                    lineHeightRef.current.value = (!isNaN(val) ? val.toFixed(2) : '1.20');
                }
                if (letterSpacingRef.current && document.activeElement !== letterSpacingRef.current) {
                    const style = window.getComputedStyle(element);
                    const ls = style.letterSpacing;
                    let ratio = 0;
                    if (ls !== 'normal' && ls !== '0px') {
                        const px = parseFloat(ls);
                        const fs = parseFloat(style.fontSize);
                        ratio = (!isNaN(px) && !isNaN(fs) && fs > 0) ? Math.round((px / fs) * 100) / 100 : 0;
                    }

                    // SEARCH FOR data-ls (high precision)
                    let el: HTMLElement | null = element;
                    while (el && el !== editorRef.current) {
                        const saved = el.getAttribute('data-ls');
                        if (saved) { ratio = parseFloat(saved); break; }
                        el = el.parentElement;
                    }
                    letterSpacingRef.current.value = (!isNaN(ratio) ? ratio.toFixed(2) : '0.00');
                }
                setCurrentWeight(normalizeEditorFontWeight(style.fontWeight));
            }
        };
        document.addEventListener('selectionchange', handleSelectionChange);
        return () => document.removeEventListener('selectionchange', handleSelectionChange);
    }, [isInputFocused]);

    const execCommand = (command: string, e: React.MouseEvent) => {
        e.preventDefault();
        document.execCommand(command, false, undefined);
        editorRef.current?.focus();
        if (editorRef.current) onChange(editorRef.current.innerHTML);
    };

    const handleInput = () => {
        if (editorRef.current) onChange(editorRef.current.innerHTML);
    };

    const applyCaptionInlineStyle = (prop: string, value: string) => {
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount || !editorRef.current) return;
        const range = sel.getRangeAt(0);
        if (range.collapsed) {
            let node = sel.anchorNode;
            if (node?.nodeType === 3) node = node.parentNode;
            const el = node as HTMLElement;
            if (el && el !== editorRef.current) {
                setStyleValue(el.style, prop, value)
                onChange(editorRef.current.innerHTML);
            }
            return;
        }
        const cloned = range.cloneContents();
        cloned.querySelectorAll('*').forEach(el => {
            clearStyleValue((el as HTMLElement).style, prop)
        });
        const wrapper = document.createElement('span');
        setStyleValue(wrapper.style, prop, value)
        wrapper.appendChild(cloned);
        editorRef.current.focus();
        document.execCommand('insertHTML', false, wrapper.outerHTML);
        onChange(editorRef.current.innerHTML);
    }

    const applyCaptionLineHeight = (value: string) => {
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount || !editorRef.current) return;
        editorRef.current.focus();
        let node = sel.anchorNode;
        if (node?.nodeType === 3) node = node.parentNode;
        let block = node as HTMLElement;
        while (block && block !== editorRef.current) {
            const d = window.getComputedStyle(block).display;
            if (d === 'block' || block.tagName === 'DIV' || block.tagName === 'P') {
                block.style.lineHeight = value;
                block.setAttribute('data-lh', value);
                onChange(editorRef.current.innerHTML);
                return;
            }
            block = block.parentElement as HTMLElement;
        }
    }

    const applySize = (newSize: number) => {
        if (inputRef.current) inputRef.current.value = newSize.toString();
        applyCaptionInlineStyle('fontSize', `${newSize}pt`);
    };

    const applyLineHeight = (newLh: number) => {
        applyCaptionLineHeight((Math.round(newLh * 100) / 100).toString());
    };


    const getSelectionLh = () => {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0 || !editorRef.current) return 1.2;
        let node = selection.anchorNode;
        if (node?.nodeType === 3) node = node.parentNode;

        // HIGHER PRECISION: Check for data-lh in ancestors
        let el = node as HTMLElement;
        while (el && el !== editorRef.current) {
            const saved = el.getAttribute('data-lh');
            if (saved) return parseFloat(saved);
            el = el.parentElement as HTMLElement;
        }

        const style = window.getComputedStyle(node as HTMLElement);
        const lh = style.lineHeight;
        if (lh === 'normal') return 1.2;
        if (lh.includes('px')) return parseFloat(lh) / parseFloat(style.fontSize);
        return parseFloat(lh) || 1.2;
    };

    const getSelectionLs = () => {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) return 0;
        let node = selection.anchorNode;
        if (node?.nodeType === 3) node = node.parentNode;
        let block = node as HTMLElement;
        
        // 1. Try to read our custom attribute first (maximum precision)
        while (block && block !== editorRef.current) {
            const saved = block.getAttribute('data-ls');
            if (saved !== null) return parseFloat(saved);
            const d = window.getComputedStyle(block).display;
            if (d === 'block' || block.tagName === 'DIV' || block.tagName === 'P') break;
            block = block.parentElement as HTMLElement;
        }

        // 2. Fallback to computed style
        if (!block) return 0;
        const style = window.getComputedStyle(block);
        const ls = style.letterSpacing;
        if (ls === 'normal' || ls === '0px') return 0;
        const px = parseFloat(ls);
        const fs = parseFloat(style.fontSize);
        return (!isNaN(px) && !isNaN(fs) && fs > 0) ? Math.round((px / fs) * 100) / 100 : 0;
    };

    /**
     * Apply letter-spacing (in em) to the nearest block ancestor.
     */
    const applyLetterSpacing = (lsEm: number) => {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0 || !editorRef.current) return;
        
        // Find all block elements (DIV, P) within the editor that intersect with the selection
        const blocks = Array.from(editorRef.current.querySelectorAll('div, p'))
            .filter(block => selection.containsNode(block, true));
            
        if (blocks.length > 0) {
            // Apply to all selected blocks
            blocks.forEach(block => {
                const b = block as HTMLElement;
                if (lsEm === 0) {
                    b.style.letterSpacing = '';
                    b.removeAttribute('data-ls');
                } else {
                    b.style.letterSpacing = `${lsEm}em`;
                    b.setAttribute('data-ls', lsEm.toString());
                }
            });
        } else {
            // Fallback: apply to nearest block if selection is collapsed or no blocks contain it
            let node = selection.anchorNode;
            if (node?.nodeType === 3) node = node.parentNode;
            let block = node as HTMLElement;
            
            let targetBlock: HTMLElement | null = null;
            while (block && block !== editorRef.current) {
                const d = window.getComputedStyle(block).display;
                if (d === 'block' || block.tagName === 'DIV' || block.tagName === 'P') {
                    targetBlock = block;
                    break;
                }
                block = block.parentElement as HTMLElement;
            }

            if (!targetBlock && editorRef.current) {
                document.execCommand('formatBlock', false, 'div');
                const newSel = window.getSelection();
                let n = newSel?.anchorNode;
                if (n?.nodeType === 3) n = n.parentNode;
                targetBlock = n as HTMLElement;
            }

            if (targetBlock) {
                if (lsEm === 0) {
                    targetBlock.style.letterSpacing = '';
                    targetBlock.removeAttribute('data-ls');
                } else {
                    targetBlock.style.letterSpacing = `${lsEm}em`;
                    targetBlock.setAttribute('data-ls', lsEm.toString());
                }
            }
        }
        
        if (editorRef.current) onChange(editorRef.current.innerHTML);
    };

    const getSelectionSize = () => {
        if (inputRef.current && inputRef.current.value) return parseFloat(inputRef.current.value);
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) return 6.5;
        let node = selection.anchorNode;
        if (node?.nodeType === 3) node = node.parentNode;
        return Math.round(parseFloat(window.getComputedStyle(node as HTMLElement).fontSize) * 0.75 * 2) / 2;
    };

    return (
        <div className="flex flex-col border border-input rounded-md overflow-hidden bg-white focus-within:ring-1 focus-within:ring-ring">
            {/* Toolbar */}
            <div className="flex flex-wrap bg-slate-50 border-b p-1 gap-1 items-center">
                <Button variant="ghost" size="icon-sm" className="h-6 w-6" onMouseDown={(e) => execCommand('bold', e)} title="Negrita"><b>B</b></Button>
                <Button variant="ghost" size="icon-sm" className="h-6 w-6" onMouseDown={(e) => execCommand('italic', e)} title="Cursiva"><i>I</i></Button>
                <Button variant="ghost" size="icon-sm" className="h-6 w-6" onMouseDown={(e) => execCommand('removeFormat', e)} title="Borrar Formato"><Trash2 className="h-3 w-3 text-slate-400" /></Button>

                <div className="h-4 w-px bg-slate-300 mx-1" />

                {/* Font Weight */}
                <select
                    className="h-6 text-[10px] rounded border bg-white px-1 outline-none font-medium"
                    value={currentWeight}
                    onChange={(e) => {
                        const weight = e.target.value;
                        setCurrentWeight(weight);
                        applyCaptionInlineStyle('fontWeight', weight);
                    }}
                >
                    {FONT_WEIGHT_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                            {option.label}
                        </option>
                    ))}
                </select>

                <div className="h-4 w-px bg-slate-300 mx-1" />

                {/* Font Size stepper */}
                <div className="flex items-center bg-white border rounded">
                    <Button variant="ghost" size="icon-sm" className="h-6 w-6 rounded-none border-r"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            const adjust = (v: number) => { const s = Math.max(5, Math.min(72, getSelectionSize() + v)); if (inputRef.current) inputRef.current.value = s.toString(); applySize(s); };
                            adjust(-0.5);
                            const iv = setInterval(() => adjust(-0.5), 150);
                            const stop = () => { clearInterval(iv); window.removeEventListener('mouseup', stop); };
                            window.addEventListener('mouseup', stop);
                        }}
                    >-</Button>
                    <input ref={inputRef} type="text" className="h-6 w-10 text-[10px] text-center outline-none bg-transparent" placeholder="pt"
                        onFocus={() => setIsInputFocused(true)}
                        onBlur={(e) => { setIsInputFocused(false); const v = parseFloat(e.target.value); if (!isNaN(v)) applySize(v); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                    />
                    <Button variant="ghost" size="icon-sm" className="h-6 w-6 rounded-none border-l"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            const adjust = (v: number) => { const s = Math.max(5, Math.min(72, getSelectionSize() + v)); if (inputRef.current) inputRef.current.value = s.toString(); applySize(s); };
                            adjust(0.5);
                            const iv = setInterval(() => adjust(0.5), 150);
                            const stop = () => { clearInterval(iv); window.removeEventListener('mouseup', stop); };
                            window.addEventListener('mouseup', stop);
                        }}
                    >+</Button>
                </div>

                <div className="h-4 w-px bg-slate-300 mx-1" />

                {/* Line Height stepper */}
                <div className="flex items-center bg-white border rounded">
                    <Button variant="ghost" size="icon-sm" className="h-6 w-6 rounded-none border-r"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            let startVal = getSelectionLh(); 
                            const adjust = (v: number) => { 
                                startVal = Math.round(Math.max(0.4, Math.min(3.0, startVal + v)) * 100) / 100; 
                                if (lineHeightRef.current) lineHeightRef.current.value = startVal.toFixed(2); 
                                applyLineHeight(startVal); 
                            };
                            adjust(-0.05);
                            const iv = setInterval(() => adjust(-0.05), 150);
                            const stop = () => { clearInterval(iv); window.removeEventListener('mouseup', stop); };
                            window.addEventListener('mouseup', stop);
                        }}
                    >-</Button>
                    <input ref={lineHeightRef} type="text" className="h-6 w-8 text-[10px] text-center outline-none bg-transparent" placeholder="1.2"
                        onFocus={() => setIsInputFocused(true)}
                        onBlur={(e) => { setIsInputFocused(false); const v = parseFloat(e.target.value); if (!isNaN(v)) applyLineHeight(v); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                    />
                    <Button variant="ghost" size="icon-sm" className="h-6 w-6 rounded-none border-l"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            let startVal = getSelectionLh(); 
                            const adjust = (v: number) => { 
                                startVal = Math.round(Math.max(0.4, Math.min(3.0, startVal + v)) * 100) / 100; 
                                if (lineHeightRef.current) lineHeightRef.current.value = startVal.toFixed(2); 
                                applyLineHeight(startVal); 
                            };
                            adjust(0.05);
                            const iv = setInterval(() => adjust(0.05), 150);
                            const stop = () => { clearInterval(iv); window.removeEventListener('mouseup', stop); };
                            window.addEventListener('mouseup', stop);
                        }}
                    >+</Button>
                </div>

                <div className="h-4 w-px bg-slate-300 mx-1" />

                {/* Alignment — fully local, inside the HTML */}
                <Button variant="ghost" size="icon-sm" className="h-6 w-6" onMouseDown={(e) => execCommand('justifyLeft', e)} title="Alinear izquierda"><AlignLeft className="h-3 w-3" /></Button>
                <Button variant="ghost" size="icon-sm" className="h-6 w-6" onMouseDown={(e) => execCommand('justifyCenter', e)} title="Centrar"><AlignCenter className="h-3 w-3" /></Button>
                <Button variant="ghost" size="icon-sm" className="h-6 w-6" onMouseDown={(e) => execCommand('justifyRight', e)} title="Alinear derecha"><AlignRight className="h-3 w-3" /></Button>

                <div className="h-4 w-px bg-slate-300 mx-1" />

                {/* Letter Spacing (Kerning) stepper — applied at block level, no font-size side effects */}
                <span className="text-[9px] text-slate-400 font-medium select-none">LS</span>
                <div className="flex items-center bg-white border rounded">
                    <Button variant="ghost" size="icon-sm" className="h-6 w-6 rounded-none border-r"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            editorRef.current?.focus();
                            
                            let startVal = getSelectionLs();
                            const adjust = (v: number) => {
                                startVal = Math.round((startVal + v) * 100) / 100;
                                if (letterSpacingRef.current) letterSpacingRef.current.value = startVal.toString();
                                applyLetterSpacing(startVal);
                            };
                            
                            adjust(-0.01);
                            const iv = setInterval(() => adjust(-0.01), 100);
                            const stop = () => { clearInterval(iv); window.removeEventListener('mouseup', stop); };
                            window.addEventListener('mouseup', stop);
                        }}
                    >-</Button>
                    <input
                        ref={letterSpacingRef}
                        type="text"
                        className="h-6 w-10 text-[10px] text-center outline-none bg-transparent"
                        placeholder="0em"
                        onFocus={() => setIsInputFocused(true)}
                        onBlur={(e) => {
                            setIsInputFocused(false);
                            const v = parseFloat(e.target.value);
                            if (!isNaN(v)) applyLetterSpacing(v);
                        }}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                    />
                    <Button variant="ghost" size="icon-sm" className="h-6 w-6 rounded-none border-l"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            editorRef.current?.focus();
                            
                            let startVal = getSelectionLs();
                            const adjust = (v: number) => {
                                startVal = Math.round((startVal + v) * 100) / 100;
                                if (letterSpacingRef.current) letterSpacingRef.current.value = startVal.toString();
                                applyLetterSpacing(startVal);
                            };
                            
                            adjust(0.01);
                            const iv = setInterval(() => adjust(0.01), 100);
                            const stop = () => { clearInterval(iv); window.removeEventListener('mouseup', stop); };
                            window.addEventListener('mouseup', stop);
                        }}
                    >+</Button>
                </div>
            </div>

            {/* Editable area */}
            <div
                ref={editorRef}
                contentEditable
                onInput={handleInput}
                className="min-h-15 p-2 text-[8pt] outline-none leading-snug"
                style={{ direction: 'ltr', whiteSpace: 'pre-wrap' }}
            />
        </div>
    )
}

export function BuilderCanvas({ template, assets = [], datasetSchema: initialSchema = [] }: { template: TemplateData, assets?: AssetItem[], datasetSchema?: FieldDef[] }) {
    const initialElements = useMemo(() => parseTemplateElementsJson(template.elements_json), [template.elements_json])

    const [elements, setElements] = useState<TemplateElement[]>(initialElements)
    const [selectedIds, setSelectedIds] = useState<string[]>([])
    const [canvasZoom, setCanvasZoom] = useState(1)
    const [showPrintGuides, setShowPrintGuides] = useState(true)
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
    const [history, setHistory] = useState<TemplateElement[][]>([initialElements])
    const [historyIndex, setHistoryIndex] = useState(0)

    // Dragging State
    const [isDragging, setIsDragging] = useState(false)
    const [dragOffsets, setDragOffsets] = useState<{ id: string, offsetX: number, offsetY: number }[]>([])

    // Resizing State
    const [isResizing, setIsResizing] = useState(false)
    const [resizeHandle, setResizeHandle] = useState<string | null>(null)
    const [resizeStartRect, setResizeStartRect] = useState<{ x: number, y: number, w: number, h: number } | null>(null)
    const [resizeStartMouse, setResizeStartMouse] = useState<{ x: number, y: number } | null>(null)
    const [resizingElementId, setResizingElementId] = useState<string | null>(null)

    const [isPreviewMode, setIsPreviewMode] = useState(false)
    const [isLoadingRandom, setIsLoadingRandom] = useState(false)
    const [previewData, setPreviewData] = useState<PreviewData | null>(null)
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
        return enrichProductDataWithIcons(previewData, assetMap) as PreviewData
    }, [previewData, assetMap])

    // Helper: resuelve zone_home_en desde el Glosario antes de enriquecer (preview del builder)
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

    useEffect(() => {
        if (!isPreviewMode) return

        let cancelled = false

        const refreshPreview = async () => {
            if (effectivePreviewSource === 'custom_datasets' || !effectivePreviewSource) return
            const { brandScope: previewBrandScope, privateLabelClientName: previewClientName } = getPreviewScopeArgs()
            const data = isCoreCatalog
                ? await getTemplatePreviewBase(catalogScope, previewBrandScope, previewClientName)
                : await getPreviewProduct(effectivePreviewSource, previewBrandScope, previewClientName)
            const resolvedAssets = await resolveAssetsAction([])
            if (!cancelled) {
                setPreviewData(await enrichWithZone(data, resolvedAssets))
            }
        }

        refreshPreview()

        return () => {
            cancelled = true
        }
    }, [catalogScope, effectivePreviewSource, getPreviewScopeArgs, isCoreCatalog, isPreviewMode])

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

    const handleDataSourceChange = async (newSource: string) => {
        setDataSource(newSource)
        setIsModified(true)
        const nextIsCoreCatalog = isCoreCatalogDataSource(newSource)
        const nextCatalogScope: CatalogScope = nextIsCoreCatalog ? 'sku' : catalogScope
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

        // Reload preview product for the new source
        // For custom_datasets, the effectivePreviewSource will resolve when linkedDatasets load
        const nextBrandScope = nextIsCoreCatalog ? brandScope : 'firplak'
        const nextPrivateLabelClientName =
            nextIsCoreCatalog && brandScope === 'private_label'
                ? String(privateLabelClientName || '').trim()
                : null
        const data = nextIsCoreCatalog
            ? await getTemplatePreviewBase(nextCatalogScope, nextBrandScope, nextPrivateLabelClientName)
            : await getPreviewProduct(newSource, nextBrandScope, nextPrivateLabelClientName)
        const assetsRemote = await resolveAssetsAction([])
        setPreviewData(await enrichWithZone(data, assetsRemote))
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
    const printSafeMarginPx = PRINT_SAFE_MARGIN_MM * PIXELS_PER_MM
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
        updateCanvasZoom(Math.min(availableWidth / CANVAS_WIDTH, availableHeight / CANVAS_HEIGHT, 1))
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
    const commitHistory = useCallback((newElements: TemplateElement[]) => {
        setElements(newElements)
        setIsModified(true)

        setHistory(prev => {
            // Use the current historyIndex to slice. 
            // Note: Since we need historyIndex here, we must keep it in deps.
            const newHistory = prev.slice(0, historyIndex + 1)
            newHistory.push([...newElements])
            if (newHistory.length > MAX_HISTORY) {
                newHistory.shift()
                // If we shifted, the index doesn't change relative to the end, 
                // but since we are at the end, historyIndex+1 becomes the new length.
            }
            return newHistory
        })
        
        setHistoryIndex(prev => {
            const next = prev + 1
            return next >= MAX_HISTORY ? MAX_HISTORY - 1 : next
        })
    }, [historyIndex, setIsModified])

    const undo = useCallback(() => {
        if (historyIndex > 0) {
            const newIndex = historyIndex - 1
            setHistoryIndex(newIndex)
            setElements(history[newIndex])
            setIsModified(true)
            setSelectedIds([])
        }
    }, [history, historyIndex, setIsModified])

    const redo = useCallback(() => {
        if (historyIndex < history.length - 1) {
            const newIndex = historyIndex + 1
            setHistoryIndex(newIndex)
            setElements(history[newIndex])
            setIsModified(true)
            setSelectedIds([])
        }
    }, [history, historyIndex, setIsModified])

    const updateSelectedElements = useCallback((updates: Partial<TemplateElement>) => {
        setElements(prev => {
            const newElements = prev.map(el => selectedIds.includes(el.id) ? { ...el, ...updates } : el)
            commitHistory(newElements)
            return newElements
        })
    }, [selectedIds, commitHistory])

    const removeSelectedElements = useCallback(() => {
        setElements(prev => {
            const newElements = prev.filter(el => !selectedIds.includes(el.id))
            commitHistory(newElements)
            return newElements
        })
        setSelectedIds([])
    }, [selectedIds, commitHistory])

    const duplicateSelectedElements = useCallback(() => {
        if (selectedIds.length === 0) return
        setElements(prev => {
            const toCopy = prev.filter(el => selectedIds.includes(el.id))
            const newEls = toCopy.map(el => ({ ...el, id: crypto.randomUUID(), x: el.x + 10, y: el.y + 10 }))
            const newElements = [...prev, ...newEls]
            commitHistory(newElements)
            setSelectedIds(newEls.map(e => e.id))
            return newElements
        })
    }, [selectedIds, commitHistory])

    const groupElements = useCallback(() => {
        const selectedEls = elements.filter(el => selectedIds.includes(el.id) && (el.type === 'image' || el.type === 'dynamic_image'));
        if (selectedEls.length < 2) {
            toast('Selecciona al menos 2 iconos/imágenes válidas para agrupar');
            return;
        }

        const minX = Math.min(...selectedEls.map(e => e.x));
        const minY = Math.min(...selectedEls.map(e => e.y));
        const maxX = Math.max(...selectedEls.map(e => e.x + e.width));
        const maxY = Math.max(...selectedEls.map(e => e.y + e.height));

        const newId = crypto.randomUUID();
        const newGroup: TemplateElement = {
            id: newId,
            type: 'icon_group',
            x: minX,
            y: minY,
            width: maxX - minX,
            height: maxY - minY,
            groupGapMM: 2,
            groupAlign: 'flex-start',
            groupWrap: false
        };

        const newElements = elements.map(el => {
            if (selectedIds.includes(el.id) && (el.type === 'image' || el.type === 'dynamic_image')) {
                return { ...el, groupId: newId };
            }
            return el;
        });

        commitHistory([...newElements, newGroup]);
        setSelectedIds([newId]);
        toast('Elementos agrupados como fila condicional');
    }, [elements, selectedIds, commitHistory]);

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

            // Copy & Paste (Ctrl+C, Ctrl+V)
            if (e.ctrlKey && key === 'c') {
                if (!isTyping && selectedIds.length > 0) {
                    // We don't preventDefault here to allow standard text copy if something else is weirdly focused
                    // but we do our internal copy
                    const toCopy = elements.filter(el => selectedIds.includes(el.id))
                    sessionStorage.setItem('template_clipboard', JSON.stringify(toCopy))
                    toast("Elementos copiados")
                }
            }
            if (e.ctrlKey && key === 'v') {
                if (!isTyping) {
                    const stored = sessionStorage.getItem('template_clipboard')
                    if (stored) {
                        e.preventDefault() // Prevent browser default paste if we are handling it
                        try {
                            const parsed: TemplateElement[] = JSON.parse(stored)
                            const newEls = parsed.map(el => ({ 
                                ...el, 
                                id: crypto.randomUUID(), 
                                x: el.x + 10, 
                                y: el.y + 10 
                            }))
                            commitHistory([...elements, ...newEls])
                            setSelectedIds(newEls.map(e => e.id))
                            toast("Elementos pegados")
                        } catch (err) {
                            console.error(err)
                        }
                    }
                }
            }

            // Move with Arrows
            if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key) && selectedIds.length > 0) {
                if (!isTyping) {
                    e.preventDefault()
                    const step = e.shiftKey ? 20 : 4 // 5mm vs 1mm
                    const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0
                    const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0
                    
                    const newElements = elements.map(el => {
                        if (selectedIds.includes(el.id)) {
                            return { ...el, x: el.x + dx, y: el.y + dy }
                        }
                        return el
                    })
                    setElements(newElements)
                    if (!e.repeat) {
                        commitHistory(newElements)
                    } else {
                        // For repeated keys, we update state immediately and will commit eventually
                        // To keep it simple, we commit every time but we could debounce
                        commitHistory(newElements)
                    }
                }
            }
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [undo, redo, selectedIds, elements, commitHistory, removeSelectedElements, duplicateSelectedElements])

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

    const handleTogglePreview = async () => {
        if (!isPreviewMode) {
            if (!previewData) {
                const { brandScope: previewBrandScope, privateLabelClientName: previewClientName } = getPreviewScopeArgs()
                const data = isCoreCatalog
                    ? await getTemplatePreviewBase(catalogScope, previewBrandScope, previewClientName)
                    : await getPreviewProduct(effectivePreviewSource, previewBrandScope, previewClientName)
                // Resolve system asset URLs (icons, logos) and enrich product data with icon fields
                const assetMap = await resolveAssetsAction([])
                setPreviewData(await enrichWithZone(data, assetMap))
            }
        }
        setIsPreviewMode(!isPreviewMode)
    }

    const handleRandomPreview = async () => {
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

    const handleBasePreview = async () => {
        setIsLoadingRandom(true)
        try {
            const { brandScope: previewBrandScope, privateLabelClientName: previewClientName } = getPreviewScopeArgs()
            const data = isCoreCatalog
                ? await getTemplatePreviewBase(catalogScope, previewBrandScope, previewClientName)
                : await getPreviewProduct(effectivePreviewSource, previewBrandScope, previewClientName)
            const assetMap = await resolveAssetsAction([])
            setPreviewData(await enrichWithZone(data, assetMap))
        } finally {
            setIsLoadingRandom(false)
        }
    }

    const handleSelectPreviewTarget = async (target: TemplatePreviewTargetOption) => {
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

        commitHistory(type === 'rectangle' ? [newEl, ...elements] : [...elements, newEl])
        setSelectedIds([newEl.id])
    }

    // Remove un-hoisted funcs
    // Align Tools
    const alignElements = (alignment: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => {
        if (selectedIds.length < 2) return
        const selectedEls = elements.filter(el => selectedIds.includes(el.id))
        const newElements = elements.map(el => {
            if (!selectedIds.includes(el.id)) return el
            let newX = el.x
            let newY = el.y

            if (alignment === 'left') {
                newX = Math.min(...selectedEls.map(e => e.x))
            } else if (alignment === 'right') {
                const maxX = Math.max(...selectedEls.map(e => e.x + e.width))
                newX = maxX - el.width
            } else if (alignment === 'center') {
                const minX = Math.min(...selectedEls.map(e => e.x))
                const maxX = Math.max(...selectedEls.map(e => e.x + e.width))
                const centerX = (minX + maxX) / 2
                newX = centerX - (el.width / 2)
            } else if (alignment === 'top') {
                newY = Math.min(...selectedEls.map(e => e.y))
            } else if (alignment === 'bottom') {
                const maxY = Math.max(...selectedEls.map(e => e.y + e.height))
                newY = maxY - el.height
            } else if (alignment === 'middle') {
                const minY = Math.min(...selectedEls.map(e => e.y))
                const maxY = Math.max(...selectedEls.map(e => e.y + e.height))
                const centerY = (minY + maxY) / 2
                newY = centerY - (el.height / 2)
            }
            return { ...el, x: Math.round(newX), y: Math.round(newY) }
        })
        commitHistory(newElements)
    }

    const alignWorkspace = (alignment: 'center_h' | 'center_v') => {
        if (selectedIds.length !== 1) return
        const el = elements.find(e => e.id === selectedIds[0])
        if (!el) return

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

    // Distribute Tools
    const distributeElements = (axis: 'horizontal' | 'vertical') => {
        if (selectedIds.length < 3) return
        const selectedEls = elements.filter(el => selectedIds.includes(el.id))

        if (axis === 'horizontal') {
            const sorted = [...selectedEls].sort((a, b) => a.x - b.x)
            const firstEl = sorted[0]
            const lastEl = sorted[sorted.length - 1]
            const totalSpan = (lastEl.x + lastEl.width) - firstEl.x
            const totalElemWidth = sorted.reduce((sum, el) => sum + el.width, 0)
            const gap = (totalSpan - totalElemWidth) / (sorted.length - 1)

            let currentX = firstEl.x + firstEl.width + gap
            const positions: Record<string, number> = {}
            for (let i = 1; i < sorted.length - 1; i++) {
                positions[sorted[i].id] = Math.round(currentX)
                currentX += sorted[i].width + gap
            }

            const newElements = elements.map(el => {
                if (!selectedIds.includes(el.id)) return el
                if (positions[el.id] !== undefined) return { ...el, x: positions[el.id] }
                return el
            })
            commitHistory(newElements)

        } else {
            const sorted = [...selectedEls].sort((a, b) => a.y - b.y)
            const firstEl = sorted[0]
            const lastEl = sorted[sorted.length - 1]
            const totalSpan = (lastEl.y + lastEl.height) - firstEl.y
            const totalElemHeight = sorted.reduce((sum, el) => sum + el.height, 0)
            const gap = (totalSpan - totalElemHeight) / (sorted.length - 1)

            let currentY = firstEl.y + firstEl.height + gap
            const positions: Record<string, number> = {}
            for (let i = 1; i < sorted.length - 1; i++) {
                positions[sorted[i].id] = Math.round(currentY)
                currentY += sorted[i].height + gap
            }

            const newElements = elements.map(el => {
                if (!selectedIds.includes(el.id)) return el
                if (positions[el.id] !== undefined) return { ...el, y: positions[el.id] }
                return el
            })
            commitHistory(newElements)
        }
    }

    // Drag, Drop and Resize Implementation
    const handleCanvasClick = (e: MouseEvent) => {
        if (e.target === canvasRef.current) {
            setSelectedIds([])
        }
    }

    const handleMouseDownOnElement = (e: MouseEvent, id: string) => {
        e.stopPropagation()
        let newSelectedIds = [...selectedIds]

        if (e.shiftKey) {
            if (newSelectedIds.includes(id)) {
                newSelectedIds = newSelectedIds.filter(i => i !== id)
            } else {
                newSelectedIds.push(id)
            }
        } else {
            if (!newSelectedIds.includes(id)) {
                newSelectedIds = [id]
            }
        }

        setSelectedIds(newSelectedIds)

        if (!canvasRef.current || newSelectedIds.length === 0) return
        const rect = canvasRef.current.getBoundingClientRect()
        const mouseX = (e.clientX - rect.left) / canvasZoom
        const mouseY = (e.clientY - rect.top) / canvasZoom

        const offsets = newSelectedIds?.map(selectedId => {
            const el = elements.find(el => el.id === selectedId)
            return el ? { id: selectedId, offsetX: mouseX - el.x, offsetY: mouseY - el.y } : null
        }).filter((o): o is { id: string, offsetX: number, offsetY: number } => o !== null)

        setDragOffsets(offsets)
        setIsDragging(true)
    }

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

    useEffect(() => {
        const handleMouseMove = (e: globalThis.MouseEvent) => {
            if (isDragging && selectedIds.length > 0 && canvasRef.current) {
                const rect = canvasRef.current.getBoundingClientRect()
                const mouseX = (e.clientX - rect.left) / canvasZoom
                const mouseY = (e.clientY - rect.top) / canvasZoom

                setElements(prev => prev.map(el => {
                    if (selectedIds.includes(el.id)) {
                        const offset = dragOffsets.find(o => o.id === el.id)
                        if (offset) {
                            if (el.type === 'rectangle') {
                                return { ...el, ...moveRectangleWithinCanvas(el, mouseX - offset.offsetX, mouseY - offset.offsetY, CANVAS_WIDTH, CANVAS_HEIGHT) }
                            }
                            return { ...el, x: Math.round(mouseX - offset.offsetX), y: Math.round(mouseY - offset.offsetY) }
                        }
                    }
                    return el
                }))
            } else if (isResizing && resizingElementId && resizeStartRect && resizeStartMouse) {
                const dx = (e.clientX - resizeStartMouse.x) / canvasZoom
                const dy = (e.clientY - resizeStartMouse.y) / canvasZoom

                setElements(prev => prev.map(el => {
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
                }))
            }
        }

        const handleMouseUp = () => {
            if (isDragging || isResizing) {
                // Determine if state actually changed before committing to history
                // (Optimization: only commit when mouse is released to avoid overwhelming history)
                commitHistory(elements)
            }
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
    }, [CANVAS_HEIGHT, CANVAS_WIDTH, canvasZoom, isDragging, isResizing, selectedIds, dragOffsets, resizeStartRect, resizeStartMouse, resizeHandle, resizingElementId, commitHistory, elements])

    const activeEl = selectedIds.length === 1 ? elements.find(e => e.id === selectedIds[0]) : null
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
            setPropertiesPanelTab(nextTab)
        }, 0)

        return () => window.clearTimeout(timer)
    }, [selectedIds])

    // Helper to render Resize Handles
    const renderResizeHandles = (el: TemplateElement) => {
        if (!selectedIds.includes(el.id) || selectedIds.length > 1) return null;

        const handleClass = "absolute w-3 h-3 bg-white border border-blue-600 rounded-full z-20 hover:scale-125 transition-transform"
        return (
            <>
                {/* Corners */}
                <div className={`${handleClass} -top-1.5 -left-1.5 cursor-nwse-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'nw')} />
                <div className={`${handleClass} -top-1.5 -right-1.5 cursor-nesw-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'ne')} />
                <div className={`${handleClass} -bottom-1.5 -left-1.5 cursor-nesw-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'sw')} />
                <div className={`${handleClass} -bottom-1.5 -right-1.5 cursor-nwse-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'se')} />
                {/* Edges */}
                <div className={`${handleClass} top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'w')} />
                <div className={`${handleClass} top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'e')} />
                <div className={`${handleClass} left-1/2 -top-1.5 -translate-x-1/2 cursor-ns-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 'n')} />
                <div className={`${handleClass} left-1/2 -bottom-1.5 -translate-x-1/2 cursor-ns-resize`} onMouseDown={(e) => handleResizeMouseDown(e, el.id, 's')} />
            </>
        )
    }

    return (
        <div className="flex flex-col gap-4 xl:min-h-0 xl:flex-1 xl:flex-row xl:overflow-hidden">
            {/* Toolbar / Canvas Area */}
            <div className="flex min-w-0 flex-col gap-3 xl:min-h-0 xl:flex-1 xl:overflow-hidden">
                <div className="shrink-0 rounded-xl border bg-white p-3 shadow-sm">
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 max-sm:basis-full max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:pb-1" aria-label="Agregar elementos al lienzo">
                        <Button variant="outline" size="sm" onClick={() => addElement('text')}>
                            <Type className="h-4 w-4 mr-2" /> Texto
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => addElement('dynamic_text')}>
                            <Box className="h-4 w-4 mr-2" /> Variable
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => addElement('image')}>
                            <ImageIcon className="h-4 w-4 mr-2" /> Imagen/Logo
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => addElement('dynamic_image')}
                            disabled={isCoreCatalog && catalogScope === 'family'}
                            title={isCoreCatalog && catalogScope === 'family'
                                ? 'Los iconos condicionales requieren atributos de referencia.'
                                : 'Icono condicional que aparece o desaparece según el producto'}
                        >
                            <ImageIcon className="h-4 w-4 mr-2 text-indigo-500" /> Icono Variable
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => addElement('barcode')}
                            disabled={isCoreCatalog && catalogScope !== 'sku'}
                            title={isCoreCatalog && catalogScope !== 'sku' ? 'El código de barras solo está disponible para plantillas de SKU completo.' : undefined}
                        >
                            ||| Barcode
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => addElement('document_qr')} title="QR para documentos publicos relacionados o fijos">
                            <QrCode className="h-4 w-4 mr-2" /> QR documento
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => addElement('dashed_line')}>
                            <Minus className="h-4 w-4 mr-2" /> Línea
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => addElement('rectangle')}>
                            <Box className="h-4 w-4 mr-2" /> Rectángulo
                        </Button>
                        </div>

                        <div className="flex shrink-0 items-center gap-1 sm:border-l sm:border-slate-200 sm:pl-2">
                        <Button variant="ghost" size="icon" disabled={historyIndex <= 0} onClick={undo} title="Deshacer (Ctrl+Z)">
                            <Undo2 className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" disabled={historyIndex >= history.length - 1} onClick={redo} title="Rehacer (Ctrl+Y)">
                            <Redo2 className="h-4 w-4" />
                        </Button>
                        </div>

                        {/* Alignment Tools (Visible when multiple elements are selected) */}
                        {selectedIds.length > 1 && (
                            <div className="flex max-w-full flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-1">
                                <Button title="Alinear a la Izquierda" variant="ghost" size="icon-sm" onClick={() => alignElements('left')}><AlignHorizontalJustifyStart className="h-4 w-4 text-blue-600" /></Button>
                                <Button title="Alinear al Centro Horizontal" variant="ghost" size="icon-sm" onClick={() => alignElements('center')}><AlignHorizontalJustifyCenter className="h-4 w-4 text-blue-600" /></Button>
                                <Button title="Alinear a la Derecha" variant="ghost" size="icon-sm" onClick={() => alignElements('right')}><AlignRight className="h-4 w-4 text-blue-600" /></Button>
                                <Button title="Alinear Arriba" variant="ghost" size="icon-sm" onClick={() => alignElements('top')}><AlignVerticalJustifyStart className="h-4 w-4 text-blue-600" /></Button>
                                <Button title="Alinear al Centro Vertical" variant="ghost" size="icon-sm" onClick={() => alignElements('middle')}><AlignVerticalJustifyCenter className="h-4 w-4 text-blue-600" /></Button>
                                <Button title="Alinear Abajo" variant="ghost" size="icon-sm" onClick={() => alignElements('bottom')}><AlignVerticalJustifyEnd className="h-4 w-4 text-blue-600" /></Button>
                                {/* Distribute (requires 3+ elements) */}
                                {selectedIds.length >= 3 && (
                                    <>
                                        <div className="w-px bg-slate-300 mx-0.5 self-stretch" />
                                        <Button title="Distribuir uniformemente (Horizontal)" variant="ghost" size="icon-sm" onClick={() => distributeElements('horizontal')}>
                                            <AlignHorizontalDistributeCenter className="h-4 w-4 text-indigo-500" />
                                        </Button>
                                        <Button title="Distribuir uniformemente (Vertical)" variant="ghost" size="icon-sm" onClick={() => distributeElements('vertical')}>
                                            <AlignVerticalDistributeCenter className="h-4 w-4 text-indigo-500" />
                                        </Button>
                                    </>
                                )}
                            </div>
                        )}

                        {/* Alignment Workspace (Visible when 1 element is selected) */}
                        {selectedIds.length === 1 && (
                            <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-1">
                                <Button title="Centrar Horizontalmente en Lienzo" variant="ghost" size="icon-sm" onClick={() => alignWorkspace('center_h')}><AlignHorizontalSpaceAround className="h-4 w-4" /></Button>
                                <Button title="Centrar Verticalmente en Lienzo" variant="ghost" size="icon-sm" onClick={() => alignWorkspace('center_v')}><AlignVerticalSpaceAround className="h-4 w-4" /></Button>
                            </div>
                        )}

                        {selectedIds.length > 0 && (
                            <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-1">
                                {selectedIds.length > 1 && elements.filter(e => selectedIds.includes(e.id)).every(e => e.type === 'image' || e.type === 'dynamic_image') && (
                                    <Button title="Agrupar Iconos (Group)" variant="ghost" size="icon-sm" onClick={groupElements}><LayoutGrid className="h-4 w-4 text-orange-600" /></Button>
                                )}
                                {selectedIds.length === 1 && elements.find(e => e.id === selectedIds[0])?.type === 'icon_group' && (
                                    <Button title="Desagrupar (Ungroup)" variant="ghost" size="icon-sm" onClick={ungroupElements}><Combine className="h-4 w-4 text-orange-600" /></Button>
                                )}
                                <Button title="Duplicar (Ctrl+C & Ctrl+V)" variant="ghost" size="icon-sm" onClick={duplicateSelectedElements}><Copy className="h-4 w-4 text-green-600" /></Button>
                                <Button title="Eliminar (Supr)" variant="ghost" size="icon-sm" onClick={removeSelectedElements}><Trash2 className="h-4 w-4 text-red-600" /></Button>
                            </div>
                        )}

                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                        <div className="flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => zoomCanvasBy(-CANVAS_ZOOM_STEP)}
                                disabled={!canZoomOut}
                                title="Alejar lienzo"
                            >
                                <ZoomOut className="h-4 w-4" />
                            </Button>
                            <button
                                type="button"
                                onClick={() => updateCanvasZoom(1)}
                                className="min-w-12 rounded-md px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-white hover:text-slate-900"
                                title="Volver a 100%"
                            >
                                {zoomPercent}%
                            </button>
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => zoomCanvasBy(CANVAS_ZOOM_STEP)}
                                disabled={!canZoomIn}
                                title="Acercar lienzo"
                            >
                                <ZoomIn className="h-4 w-4" />
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={fitCanvasToWorkbench}
                                title="Ajustar hoja al area visible"
                                className="h-8 px-2 text-xs"
                            >
                                Ajustar
                            </Button>
                            <Button
                                variant={showPrintGuides ? 'secondary' : 'ghost'}
                                size="sm"
                                onClick={() => setShowPrintGuides(prev => !prev)}
                                title={`Mostrar u ocultar guia segura de impresion (${PRINT_SAFE_MARGIN_MM} mm)`}
                                className="h-8 px-2 text-xs"
                            >
                                <Ruler className="mr-1.5 h-3.5 w-3.5" />
                                Guia
                            </Button>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>button]:flex-1 sm:ml-auto sm:shrink-0">
                            <Button variant={isPreviewMode ? 'default' : 'secondary'} className={isPreviewMode ? 'bg-indigo-600 hover:bg-indigo-700' : ''} onClick={handleTogglePreview}>
                                {isPreviewMode ? <EyeOff className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
                                {isPreviewMode ? 'Salir de Preview' : 'Live Preview'}
                            </Button>
                            <Button onClick={handleSave} disabled={isSaving || !isModified || (isCoreCatalog && scopeValidationIssues.length > 0)}>
                                {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                                {isModified ? '* Guardar Cambios' : 'Guardar Plantilla'}
                            </Button>
                        </div>
                    </div>
                </div>

                {/* Secondary Preview Toolbar — Dedicated space for navigation controls */}
                {isPreviewMode && (
                    <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-xl border border-indigo-100/50 bg-indigo-50/50 p-2 shadow-sm animate-in fade-in slide-in-from-top-2 duration-300">
                        <div className="mr-1 flex shrink-0 items-center gap-2 border-r border-indigo-100 pr-3">
                            <Eye className="h-3.5 w-3.5 text-indigo-500" />
                            <span className="whitespace-nowrap text-[10px] font-bold uppercase tracking-widest text-indigo-400">Navegación de Preview</span>
                        </div>
                        
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={handleBasePreview}
                            disabled={isLoadingRandom}
                            title="Volver al producto con el nombre más largo (Caso de Estrés)"
                            className="h-8 shrink-0 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-100/50 hover:text-indigo-700"
                        >
                            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                            Caso Base (Nombre Largo)
                        </Button>

                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={handleRandomPreview}
                            disabled={isLoadingRandom}
                            title="Cargar un producto aleatorio en el preview"
                            className="h-8 shrink-0 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-100/50 hover:text-indigo-700"
                        >
                            {isLoadingRandom
                                ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                : <Shuffle className="mr-1.5 h-3.5 w-3.5" />}
                            Producto Aleatorio
                        </Button>

                        {isCoreCatalog && (
                            <div className="relative w-full min-w-0 flex-1 basis-full sm:min-w-[17rem] sm:basis-[22rem]">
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
                                    className="h-8 w-full border-indigo-200 bg-white pl-8 pr-8 text-xs shadow-none"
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

                        <span className="ml-auto hidden min-[1600px]:block text-[10px] italic text-indigo-300">
                            Visualizando: {typeof previewData?.final_name_es === 'string' ? previewData.final_name_es : 'Cargando...'}
                        </span>
                    </div>
                )}

                {/* The Canvas Area */}
                <div
                    ref={workbenchRef}
                    className="h-[55dvh] min-h-72 overflow-auto overscroll-contain rounded-xl border bg-slate-100 shadow-inner xl:h-auto xl:min-h-0 xl:flex-1"
                >
                    <div
                        className="min-h-full p-8 flex items-start justify-center"
                        style={{ minWidth: scaledCanvasWidth + WORKBENCH_PADDING_PX * 2 }}
                    >
                        <div
                            style={{ width: scaledCanvasWidth, height: scaledCanvasHeight }}
                            className="shrink-0"
                        >
                            <div
                                ref={canvasRef}
                                onMouseDown={handleCanvasClick}
                                style={{
                                    width: CANVAS_WIDTH,
                                    height: CANVAS_HEIGHT,
                                    transform: `scale(${canvasZoom})`,
                                    transformOrigin: 'top left',
                                }}
                                className="bg-white shadow-xl relative ring-1 ring-slate-200 select-none overflow-hidden"
                            >
                        {showPrintGuides && (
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
                                    margen seguro {PRINT_SAFE_MARGIN_MM} mm
                                </span>
                            </div>
                        )}
                        {/* Render elements */}
                        {elements?.filter(e => !e.groupId).map((el) => {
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
                                        </div>
                                    )}
                                </>
                            );

                            return (
                                <div
                                    key={el.id}
                                    onMouseDown={(e) => handleMouseDownOnElement(e, el.id)}
                                    className={`absolute flex items-center justify-center cursor-move shadow-sm ${isSelected ? 'ring-1 ring-blue-500 z-10' : 'hover:ring-1 hover:ring-blue-300 border border-transparent hover:border-dashed hover:border-gray-400'}`}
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
                                    {renderResizeHandles(el)}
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
                                            {elements.filter(child => child.groupId === el.id).map(child => {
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
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Properties Panel */}
            <div className="flex w-full shrink-0 flex-col xl:h-full xl:w-[clamp(20rem,23vw,25rem)]">
                <Card className="flex flex-1 flex-col overflow-hidden bg-slate-50/50 shadow-inner xl:min-h-0">
                    <div className="shrink-0 border-b border-slate-200 bg-white/50 p-4 backdrop-blur-sm">
                        <h3 className="font-bold text-slate-800 flex items-center gap-2">
                            <Box className="h-4 w-4 text-indigo-500" />
                            Propiedades
                        </h3>
                        <div className="mt-3 flex items-center justify-between gap-2">
                            <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-1">
                                <button
                                    type="button"
                                    className={cn(
                                        "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors",
                                        propertiesPanelTab === 'element'
                                            ? "bg-white text-indigo-700 shadow-sm"
                                            : "text-slate-500 hover:text-slate-700"
                                    )}
                                    onClick={() => setPropertiesPanelTab('element')}
                                >
                                    <Box className="h-3.5 w-3.5" />
                                    Elemento
                                </button>
                                <button
                                    type="button"
                                    className={cn(
                                        "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors",
                                        propertiesPanelTab === 'template'
                                            ? "bg-white text-indigo-700 shadow-sm"
                                            : "text-slate-500 hover:text-slate-700"
                                    )}
                                    onClick={() => setPropertiesPanelTab('template')}
                                >
                                    <FileEdit className="h-3.5 w-3.5" />
                                    Plantilla
                                </button>
                            </div>
                            {selectedIds.length > 1 && (
                                <span className="bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-bold text-[10px]">
                                    {selectedIds.length} ítems
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="p-4 pb-10 custom-scrollbar xl:flex-1 xl:overflow-y-auto">
                    {propertiesPanelTab === 'element' ? (
                        activeEl ? (
                        <div className="flex flex-col gap-4">
                            <div>
                                <Label className="text-xs text-muted-foreground uppercase tracking-wider mb-1 block">Tipo de Elemento</Label>
                                <Input value={activeEl.type.replace('_', ' ').toUpperCase()} disabled className="bg-muted text-xs font-semibold shadow-none border-transparent" />
                            </div>

                            {/* Required Field Toggle */}
                            {(activeEl.type === 'text' || activeEl.type === 'dynamic_text' || activeEl.type === 'image' || activeEl.type === 'barcode' || activeEl.type === 'document_qr') && (
                                <div className="flex items-center space-x-2 bg-slate-100 p-2 rounded-md border border-slate-200">
                                    <input 
                                        type="checkbox" 
                                        id="required-toggle"
                                        checked={activeEl.required || false}
                                        onChange={(e) => updateSelectedElements({ required: e.target.checked })}
                                        className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                    />
                                    <Label htmlFor="required-toggle" className="text-xs font-bold text-slate-700 cursor-pointer">
                                        Campo Obligatorio (Bloquea Exportación si está vacío)
                                    </Label>
                                    {/* Barcode-specific settings live under the barcode element properties, not here. */}
                                </div>
                            )}

                            {(activeEl.type === 'text' || activeEl.type === 'dynamic_text') && (
                                <div className="grid gap-2">
                                    <Label htmlFor="text-color" className="text-xs font-semibold text-slate-700">Color del texto</Label>
                                    <div className="flex items-center gap-3">
                                        <input id="text-color" type="color"
                                            value={/^#[0-9a-f]{6}$/i.test(activeEl.color || '') ? activeEl.color : '#000000'}
                                            onChange={event => updateSelectedElements({ color: event.target.value })}
                                            className="h-10 w-14 cursor-pointer rounded border border-slate-200 bg-white p-1" />
                                        <span className="font-mono text-sm text-slate-600">{activeEl.color || '#000000'}</span>
                                    </div>
                                </div>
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

                            {activeEl.type === 'text' && (
                                <div>
                                    <Label className="text-xs text-slate-700 font-semibold mb-1 block">Contenido del texto libre</Label>
                                    <RichTextEditor 
                                        content={activeEl.content || ''}
                                        onChange={(val) => updateSelectedElements({ content: val })}
                                        isExternalDataSource={isExternalDataSource}
                                        datasetSchema={datasetSchema}
                                        variableGroups={templateVariableGroups}
                                    />
                                    <span className="text-[10px] text-gray-500 mt-1 block">Puedes seleccionar una palabra y usar los botones para ponerla en <b>Negrita</b>, <i>Cursiva</i>, etc.</span>
                                </div>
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
                                            content={activeEl.caption || ''}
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

                            {(activeEl.type === 'text' || activeEl.type === 'dynamic_text') && (
                                <div className="space-y-4 border-t pt-4 border-slate-200">
                                    <Label className="font-semibold text-xs text-muted-foreground uppercase flex items-center">Texto y Alineación</Label>

                                    <label className="block space-y-1 text-xs">
                                        <span>Rotación del texto</span>
                                        <select className="h-9 w-full rounded-md border border-slate-200 bg-white px-2"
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

                                    {secondaryFontFamily && (
                                        <label className="block space-y-1 text-xs">
                                            <span>Fuente del cuadro</span>
                                            <select className="h-9 w-full rounded-md border border-slate-200 bg-white px-2"
                                                value={activeEl.textFontFamily ? secondaryFontFamily : ''}
                                                onChange={e => updateSelectedElements({ textFontFamily: getRegisteredTemplateFont(e.target.value) })}>
                                                <option value="">{templateFontLabel} (principal)</option>
                                                <option value={secondaryFontFamily}>{getTemplateFontLabel(secondaryFontFamily)}</option>
                                            </select>
                                        </label>
                                    )}


                                    <div className="grid grid-cols-1 gap-3 min-[1600px]:grid-cols-2">
                                        <div>
                                            <Label className="text-[11px] mb-1 block">Alineación Horizontal</Label>
                                            <div className="flex gap-1 bg-slate-100 p-1 rounded-md border border-slate-200">
                                                <Button 
                                                    title="Izquierda"
                                                    size="icon" 
                                                    variant={activeEl.textAlign === 'left' ? 'default' : 'ghost'} 
                                                    className={cn("h-7 flex-1 shadow-none transition-all", activeEl.textAlign === 'left' ? "bg-white text-indigo-600 shadow-sm hover:bg-white" : "text-slate-500 hover:bg-slate-200")} 
                                                    onClick={() => updateSelectedElements({ textAlign: 'left' })}
                                                >
                                                    <AlignLeft className="h-4 w-4" />
                                                </Button>
                                                <Button 
                                                    title="Centro"
                                                    size="icon" 
                                                    variant={activeEl.textAlign === 'center' ? 'default' : 'ghost'} 
                                                    className={cn("h-7 flex-1 shadow-none transition-all", activeEl.textAlign === 'center' ? "bg-white text-indigo-600 shadow-sm hover:bg-white" : "text-slate-500 hover:bg-slate-200")} 
                                                    onClick={() => updateSelectedElements({ textAlign: 'center' })}
                                                >
                                                    <AlignCenter className="h-4 w-4" />
                                                </Button>
                                                <Button 
                                                    title="Derecha"
                                                    size="icon" 
                                                    variant={activeEl.textAlign === 'right' ? 'default' : 'ghost'} 
                                                    className={cn("h-7 flex-1 shadow-none transition-all", activeEl.textAlign === 'right' ? "bg-white text-indigo-600 shadow-sm hover:bg-white" : "text-slate-500 hover:bg-slate-200")} 
                                                    onClick={() => updateSelectedElements({ textAlign: 'right' })}
                                                >
                                                    <AlignRight className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        </div>
                                        <div>
                                            <Label className="text-[11px] mb-1 block">Alineación Vertical</Label>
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
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <Label className="text-[11px] mb-1 block">Kerning (espaciado)</Label>
                                            <div className="flex items-center gap-1">
                                                <Input
                                                    type="number"
                                                    step="0.01"
                                                    className="bg-white h-8 text-xs"
                                                    value={activeEl.letterSpacing ?? 0}
                                                    onChange={(e) => updateSelectedElements({ letterSpacing: parseFloat(e.target.value) || 0 })}
                                                />
                                                <span className="text-[10px] text-gray-400 shrink-0">em</span>
                                            </div>
                                        </div>
                                        <div>
                                            <Label className="text-[11px] mb-1 block">Transformación</Label>
                                            <select
                                                className="flex h-8 w-full rounded-md border border-input bg-white px-2 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                                value={activeEl.textTransform || 'none'}
                                                onChange={(e) => updateSelectedElements({ textTransform: e.target.value as TemplateElement['textTransform'] })}
                                            >
                                                <option value="none">Normal</option>
                                                <option value="uppercase">MAYÚSCULAS</option>
                                                <option value="lowercase">minúsculas</option>
                                                <option value="capitalize">Tipo Título</option>
                                                <option value="sentence">Mayuscula inicial tecnica</option>
                                            </select>
                                        </div>
                                    </div>
                                </div>
                            )}

                            <div className="space-y-4 border-t pt-4 border-slate-200">
                                <Label className="font-semibold text-xs text-muted-foreground uppercase">Medidas y Posición (Milímetros)</Label>
                                <div className="grid grid-cols-2 gap-3 bg-white p-3 rounded-md border">
                                    <div>
                                        <Label className="text-[10px] text-slate-500 mb-1 block">Eje X (Izquierda)</Label>
                                        <div className="relative">
                                            <Input type="number" step="0.5" className="h-8 text-sm pr-7" value={activeEl.x / PIXELS_PER_MM} onChange={(e) => updateSelectedElements({ x: Math.round(parseFloat(e.target.value) * PIXELS_PER_MM) || 0 })} />
                                            <span className="absolute right-2 top-2 text-[10px] text-gray-400">mm</span>
                                        </div>
                                    </div>
                                    <div>
                                        <Label className="text-[10px] text-slate-500 mb-1 block">Eje Y (Arriba)</Label>
                                        <div className="relative">
                                            <Input type="number" step="0.5" className="h-8 text-sm pr-7" value={activeEl.y / PIXELS_PER_MM} onChange={(e) => updateSelectedElements({ y: Math.round(parseFloat(e.target.value) * PIXELS_PER_MM) || 0 })} />
                                            <span className="absolute right-2 top-2 text-[10px] text-gray-400">mm</span>
                                        </div>
                                    </div>
                                    <div>
                                        <Label className="text-[10px] text-slate-500 mb-1 block">Ancho Total</Label>
                                        <div className="relative">
                                            <Input type="number" step="0.5" className="h-8 text-sm pr-7" value={activeEl.width / PIXELS_PER_MM} onChange={(e) => updateSelectedElements({ width: Math.round(parseFloat(e.target.value) * PIXELS_PER_MM) || 10 })} />
                                            <span className="absolute right-2 top-2 text-[10px] text-gray-400">mm</span>
                                        </div>
                                    </div>
                                    <div>
                                        <Label className="text-[10px] text-slate-500 mb-1 block">Alto Total</Label>
                                        <div className="relative">
                                            <Input type="number" step="0.5" className="h-8 text-sm pr-7" value={activeEl.height / PIXELS_PER_MM} onChange={(e) => updateSelectedElements({ height: Math.round(parseFloat(e.target.value) * PIXELS_PER_MM) || 10 })} />
                                            <span className="absolute right-2 top-2 text-[10px] text-gray-400">mm</span>
                                        </div>
                                    </div>
                                </div>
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
