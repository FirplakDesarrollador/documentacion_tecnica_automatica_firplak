export const TEMPLATE_FONT_OPTIONS = [
    {
        value: 'montserrat',
        label: 'Montserrat',
        cssStack: 'var(--font-montserrat), ui-sans-serif, system-ui, sans-serif',
    },
    {
        value: 'lato',
        label: 'Lato',
        cssStack: 'var(--font-lato), ui-sans-serif, system-ui, sans-serif',
    },
    {
        value: 'open_sans',
        label: 'Open Sans',
        cssStack: 'var(--font-open-sans), ui-sans-serif, system-ui, sans-serif',
    },
    {
        value: 'roboto',
        label: 'Roboto',
        cssStack: 'var(--font-roboto), ui-sans-serif, system-ui, sans-serif',
    },
    {
        value: 'poppins',
        label: 'Poppins',
        cssStack: 'var(--font-poppins), ui-sans-serif, system-ui, sans-serif',
    },
    {
        value: 'orborn',
        label: 'Orborn',
        cssStack: 'var(--font-orborn), ui-sans-serif, system-ui, sans-serif',
    },
    {
        value: 'mozaic_geo',
        label: 'Mozaic Geos',
        cssStack: 'var(--font-mozaic-geo), ui-sans-serif, system-ui, sans-serif',
    },
    {
        value: 'acumin_variable',
        label: 'Acumin Variable Concept',
        cssStack: 'var(--font-acumin-variable), ui-sans-serif, system-ui, sans-serif',
    },
    {
        value: 'titillium_web',
        label: 'Titillium Web',
        cssStack: 'var(--font-titillium-web), ui-sans-serif, system-ui, sans-serif',
    },
    {
        value: 'jost',
        label: 'Jost',
        cssStack: 'var(--font-jost), ui-sans-serif, system-ui, sans-serif',
    },
] as const

export type TemplateFontFamily = (typeof TEMPLATE_FONT_OPTIONS)[number]['value']

export const DEFAULT_TEMPLATE_FONT_FAMILY: TemplateFontFamily = 'montserrat'

export function normalizeTemplateFontFamily(value?: string | null): TemplateFontFamily {
    const normalized = String(value || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '_')

    if (
        normalized === 'mozaic_geo' ||
        normalized === 'mozaic_geo_light' ||
        normalized === 'mozaic_geo_regular' ||
        normalized === 'mozaic_geo_black'
    ) {
        return 'mozaic_geo'
    }

    const match = TEMPLATE_FONT_OPTIONS.find((option) => option.value === normalized)
    return match?.value || DEFAULT_TEMPLATE_FONT_FAMILY
}

export function getTemplateFontLabel(value?: string | null): string {
    const normalized = normalizeTemplateFontFamily(value)
    return TEMPLATE_FONT_OPTIONS.find((option) => option.value === normalized)?.label || 'Montserrat'
}

export function getRegisteredTemplateFont(value: unknown): TemplateFontFamily | undefined {
    return TEMPLATE_FONT_OPTIONS.find(option => option.value === value)?.value
}

export function getTextFontCssStack(primary?: string | null, override?: string | null): string {
    return getTemplateFontCssStack(getRegisteredTemplateFont(override) ?? primary)
}

export function getTemplateFontCssStack(value?: string | null): string {
    const normalized = normalizeTemplateFontFamily(value)
    return (
        TEMPLATE_FONT_OPTIONS.find((option) => option.value === normalized)?.cssStack ||
        TEMPLATE_FONT_OPTIONS[0].cssStack
    )
}
