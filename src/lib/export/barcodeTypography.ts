import { getTemplateFontCssStack } from '@/lib/templates/templateTypography'

const titillium = getTemplateFontCssStack('titillium_web')

export const BARCODE_FONT_OPTIONS = [
    { value: 'monospace', label: 'Monoespaciada (predeterminada)', family: 'monospace', weight: 400 },
    { value: 'ocr_b', label: 'OCR-B', family: 'var(--font-ocr-b), monospace', weight: 400 },
    { value: 'titillium_web_regular', label: 'Titillium Web Regular', family: titillium, weight: 400 },
    { value: 'titillium_web_light', label: 'Titillium Web Light', family: titillium, weight: 300 },
    { value: 'titillium_web_extra_light', label: 'Titillium Web ExtraLight', family: titillium, weight: 200 },
    { value: 'titillium_web_semibold', label: 'Titillium Web SemiBold', family: titillium, weight: 600 },
    { value: 'acumin_variable', label: 'Acumin Variable Concept', family: getTemplateFontCssStack('acumin_variable'), weight: 400 },
    { value: 'impact', label: 'Impact (del sistema)', family: `Impact, ${titillium}`, weight: 400 },
] as const

export type BarcodeFontFamily = (typeof BARCODE_FONT_OPTIONS)[number]['value']

export function resolveBarcodeFont(value: unknown) {
    return BARCODE_FONT_OPTIONS.find(option => option.value === value) ?? BARCODE_FONT_OPTIONS[0]
}
