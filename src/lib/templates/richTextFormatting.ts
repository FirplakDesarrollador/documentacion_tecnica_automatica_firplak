/**
 * Formato de texto enriquecido de las plantillas, sin React ni execCommand.
 *
 * El contenido sigue guardándose como el mismo HTML que leen la exportación y la
 * impresión. Aquí solo se decide cómo escribirlo: cada propiedad queda en un único
 * nivel (la caja, el párrafo o el fragmento), nunca anidada sobre sí misma.
 */

export type InlineTextProp = 'fontSize' | 'fontWeight' | 'fontStyle' | 'underline' | 'letterSpacing'
export type BlockTextProp = 'lineHeight' | 'textAlign'
export type TextProp = InlineTextProp | BlockTextProp

export type TextFormat = {
    /** Puntos. */
    fontSize: number
    /** Peso CSS normalizado: '300', '400', '700', '900'. */
    fontWeight: string
    fontStyle: 'normal' | 'italic'
    underline: boolean
    /** Em. */
    letterSpacing: number
    /** Múltiplo del tamaño de letra. */
    lineHeight: number
    textAlign: 'left' | 'center' | 'right'
}

export type TextFormatState = TextFormat & { mixedFontSize: boolean }

/** Posición en el contenido: cada carácter y cada salto de línea cuentan 1. */
export type TextOffsets = { start: number; end: number }

export type FormatUpdate<K extends TextProp> = (current: TextFormat[K]) => TextFormat[K]

type Leaf = Text | HTMLBRElement

const VARIABLE_CLASS = 'technical-variable'
const BLOCK_TAGS = new Set(['DIV', 'P', 'LI', 'UL', 'OL', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'])
const INLINE_TAG_BY_PROP: Partial<Record<TextProp, string[]>> = {
    fontWeight: ['B', 'STRONG'],
    fontStyle: ['I', 'EM'],
    underline: ['U'],
}
const CSS_NAME: Record<TextProp, string> = {
    fontSize: 'font-size',
    fontWeight: 'font-weight',
    fontStyle: 'font-style',
    underline: 'text-decoration',
    letterSpacing: 'letter-spacing',
    lineHeight: 'line-height',
    textAlign: 'text-align',
}
const LEGACY_ATTRIBUTE: Partial<Record<TextProp, string>> = {
    letterSpacing: 'data-ls',
    lineHeight: 'data-lh',
}

const round = (value: number) => Math.round(value * 1000) / 1000

export function isRichContent(content: string): boolean {
    return content.includes('<') || content.includes('&nbsp;')
}

export function normalizeFontWeight(weight?: string | number | null): string {
    const raw = String(weight ?? '').trim().toLowerCase()
    if (!raw || raw === 'normal') return '400'
    if (raw === 'bold') return '700'
    if (raw === 'medium') return '500'
    const numeric = Number.parseInt(raw, 10)
    return Number.isFinite(numeric) ? String(numeric) : '400'
}

export function loadContent(root: HTMLElement, content: string) {
    if (isRichContent(content)) root.innerHTML = content
    else root.textContent = content
}

export function serializeContent(root: HTMLElement): string {
    const clone = root.cloneNode(true) as HTMLElement
    clone.querySelectorAll('[contenteditable]').forEach(node => node.removeAttribute('contenteditable'))
    const html = clone.innerHTML
    if (clone.querySelector('*') || html.includes('&nbsp;')) return html
    const text = clone.textContent || ''
    return text.includes('<') ? `<div>${html}</div>` : text
}

function isBlock(node: Node): node is HTMLElement {
    return node.nodeType === 1 && BLOCK_TAGS.has((node as HTMLElement).tagName)
}

function isLeaf(node: Node): node is Leaf {
    return (node.nodeType === 3 && (node as Text).data.length > 0)
        || (node.nodeType === 1 && (node as HTMLElement).tagName === 'BR')
}

function leafLength(leaf: Leaf): number {
    return leaf.nodeType === 3 ? (leaf as Text).data.length : 1
}

export function getLeaves(root: Node): Leaf[] {
    const leaves: Leaf[] = []
    const visit = (node: Node) => {
        if (isLeaf(node)) leaves.push(node)
        else node.childNodes.forEach(visit)
    }
    root.childNodes.forEach(visit)
    return leaves
}

function positionToOffset(root: Node, container: Node, offset: number): number {
    let total = 0
    let found = false
    const visit = (node: Node) => {
        if (found) return
        if (node === container) {
            if (node.nodeType === 3) total += offset
            else Array.from(node.childNodes).slice(0, offset).forEach(child => {
                total += (isLeaf(child) ? [child] : getLeaves(child)).reduce((sum, leaf) => sum + leafLength(leaf), 0)
            })
            found = true
            return
        }
        if (isLeaf(node)) total += leafLength(node)
        else node.childNodes.forEach(visit)
    }
    visit(root)
    return total
}

export function rangeToOffsets(root: HTMLElement, range: Range): TextOffsets {
    return {
        start: positionToOffset(root, range.startContainer, range.startOffset),
        end: positionToOffset(root, range.endContainer, range.endOffset),
    }
}

function offsetToPosition(root: HTMLElement, offset: number, preferNext: boolean): { node: Node; offset: number } {
    let remaining = offset
    const leaves = getLeaves(root)
    for (let index = 0; index < leaves.length; index += 1) {
        const leaf = leaves[index]
        const length = leafLength(leaf)
        const isLast = index === leaves.length - 1
        const fits = preferNext && !isLast ? remaining < length : remaining <= length
        if (fits) {
            if (leaf.nodeType === 3) return { node: leaf, offset: remaining }
            const parent = leaf.parentNode as Node
            const position = Array.prototype.indexOf.call(parent.childNodes, leaf)
            return { node: parent, offset: position + Math.min(remaining, 1) }
        }
        remaining -= length
    }
    return { node: root, offset: root.childNodes.length }
}

export function offsetsToRange(root: HTMLElement, offsets: TextOffsets): Range {
    const range = root.ownerDocument.createRange()
    const collapsed = offsets.start === offsets.end
    const start = offsetToPosition(root, offsets.start, !collapsed)
    range.setStart(start.node, start.offset)
    const end = collapsed ? start : offsetToPosition(root, offsets.end, false)
    range.setEnd(end.node, end.offset)
    return range
}

export function contentLength(root: HTMLElement): number {
    return getLeaves(root).reduce((sum, leaf) => sum + leafLength(leaf), 0)
}

function ownValue(element: HTMLElement, prop: TextProp): string | undefined {
    const style = element.style
    if (prop === 'underline') {
        const decoration = style.textDecorationLine || style.textDecoration
        if (decoration.includes('underline')) return 'underline'
        return element.tagName === 'U' ? 'underline' : undefined
    }
    const value = style.getPropertyValue(CSS_NAME[prop]).trim()
    if (value && value !== 'inherit') return value
    if (prop === 'fontWeight' && INLINE_TAG_BY_PROP.fontWeight?.includes(element.tagName)) return 'bolder'
    if (prop === 'fontStyle' && INLINE_TAG_BY_PROP.fontStyle?.includes(element.tagName)) return 'italic'
    return undefined
}

function ancestorsOf(node: Node, root: HTMLElement): HTMLElement[] {
    const ancestors: HTMLElement[] = []
    let current = node.parentElement
    while (current && current !== root) {
        ancestors.push(current)
        current = current.parentElement
    }
    return ancestors
}

function readFontSize(chain: HTMLElement[], base: number): number {
    return [...chain].reverse().reduce((inherited, element) => {
        const value = ownValue(element, 'fontSize')
        const amount = value ? Number.parseFloat(value) : Number.NaN
        if (!value || !Number.isFinite(amount)) return inherited
        if (value.endsWith('pt')) return amount
        if (value.endsWith('px')) return round(amount * 0.75)
        if (value.endsWith('%')) return round(inherited * amount / 100)
        if (value.endsWith('em')) return round(inherited * amount)
        return inherited
    }, base)
}

/** Igual que el navegador: "bolder" (y <b>) depende del grosor que hereda. */
function readFontWeight(chain: HTMLElement[], base: string): string {
    return [...chain].reverse().reduce((inherited, element) => {
        const value = ownValue(element, 'fontWeight')
        if (!value) return inherited
        const current = Number(inherited)
        if (value === 'bolder') return current < 350 ? '400' : current < 550 ? '700' : '900'
        if (value === 'lighter') return current < 550 ? '100' : current < 750 ? '400' : '700'
        return normalizeFontWeight(value)
    }, base)
}

function readValue<K extends TextProp>(chain: HTMLElement[], prop: K, base: TextFormat): TextFormat[K] {
    const read = (): TextFormat[TextProp] => {
        if (prop === 'fontSize') return readFontSize(chain, base.fontSize)
        if (prop === 'fontWeight') return readFontWeight(chain, base.fontWeight)
        const holder = chain.find(element => ownValue(element, prop) !== undefined)
        if (!holder) return base[prop]
        const value = ownValue(holder, prop) as string
        const amount = Number.parseFloat(value)
        const holderSize = () => readFontSize(chain.slice(chain.indexOf(holder)), base.fontSize)
        switch (prop) {
            case 'fontStyle': return value === 'italic' || value === 'oblique' ? 'italic' : 'normal'
            case 'underline': return true
            case 'textAlign': return value === 'center' || value === 'right' ? value : 'left'
            case 'letterSpacing':
                if (!Number.isFinite(amount)) return 0
                return value.endsWith('px') ? round(amount * 0.75 / holderSize()) : amount
            default:
                if (!Number.isFinite(amount)) return base.lineHeight
                if (value.endsWith('px')) return round(amount * 0.75 / holderSize())
                if (value.endsWith('pt')) return round(amount / holderSize())
                return value.endsWith('%') ? amount / 100 : amount
        }
    }
    return read() as TextFormat[K]
}

function toCss(prop: TextProp, value: TextFormat[TextProp]): string {
    if (prop === 'fontSize') return `${round(value as number)}pt`
    if (prop === 'letterSpacing') return `${round(value as number)}em`
    if (prop === 'underline') return value ? 'underline' : 'none'
    return String(typeof value === 'number' ? round(value) : value)
}

function unwrap(element: HTMLElement) {
    element.replaceWith(...Array.from(element.childNodes))
}

/** Quita una propiedad de un elemento. Devuelve el nodo que lo reemplaza, si cambió. */
function removeOwn(element: HTMLElement, prop: TextProp) {
    if (prop === 'underline') {
        element.style.removeProperty('text-decoration')
        element.style.removeProperty('text-decoration-line')
    } else {
        element.style.removeProperty(CSS_NAME[prop])
    }
    const legacy = LEGACY_ATTRIBUTE[prop]
    if (legacy) element.removeAttribute(legacy)
    if (!element.getAttribute('style')) element.removeAttribute('style')

    if (INLINE_TAG_BY_PROP[prop]?.includes(element.tagName)) {
        if (element.attributes.length === 0) {
            unwrap(element)
        } else {
            const span = element.ownerDocument.createElement('span')
            Array.from(element.attributes).forEach(attribute => span.setAttribute(attribute.name, attribute.value))
            span.append(...Array.from(element.childNodes))
            element.replaceWith(span)
        }
    }
}

function setLeafStyle(leaf: Leaf, root: HTMLElement, prop: InlineTextProp, value: TextFormat[InlineTextProp]) {
    let holder = leaf.parentElement as HTMLElement
    const reusable = holder !== root && holder.tagName === 'SPAN' && holder.childNodes.length === 1
    if (!reusable) {
        holder = leaf.ownerDocument.createElement('span')
        leaf.replaceWith(holder)
        holder.append(leaf)
    }
    holder.style.setProperty(CSS_NAME[prop], toCss(prop, value))
}

/** Amplía la selección para no partir una variable como {sku_complete}. */
function expandToVariables(root: HTMLElement, offsets: TextOffsets): TextOffsets {
    const text = getLeaves(root).map(leaf => leaf.nodeType === 3 ? (leaf as Text).data : '\n').join('')
    let { start, end } = offsets
    if (start === end) return offsets
    for (const match of text.matchAll(/\{[^{}\n]+\}/g)) {
        const from = match.index
        const to = from + match[0].length
        if (start > from && start < to) start = from
        if (end > from && end < to) end = to
    }
    return { start, end }
}

function splitSelectedLeaves(root: HTMLElement, offsets: TextOffsets): Leaf[] {
    const selected: Leaf[] = []
    let position = 0
    getLeaves(root).forEach(original => {
        const length = leafLength(original)
        const from = Math.max(0, offsets.start - position)
        const to = Math.min(length, offsets.end - position)
        position += length
        if (from >= to) return
        let leaf = original
        if (leaf.nodeType === 3) {
            if (to < length) (leaf as Text).splitText(to)
            if (from > 0) leaf = (leaf as Text).splitText(from)
        }
        selected.push(leaf)
    })
    return selected
}

function hasBlockInside(element: HTMLElement): boolean {
    return Array.from(element.querySelectorAll('*')).some(isBlock)
}

/** Devuelve el párrafo de una hoja; si el texto está suelto, lo envuelve en uno. */
function ensureBlock(leaf: Leaf, root: HTMLElement): HTMLElement {
    let current: Node = leaf
    let parent = current.parentElement as HTMLElement
    while (parent !== root && !isBlock(parent) && !hasBlockInside(parent)) {
        current = parent
        parent = current.parentElement as HTMLElement
    }
    if (parent !== root && isBlock(parent) && !hasBlockInside(parent)) return parent

    const isInlineSibling = (node: Node | null): node is Node => Boolean(
        node && !isBlock(node) && !(node.nodeType === 1 && hasBlockInside(node as HTMLElement)),
    )
    let first = current
    while (isInlineSibling(first.previousSibling)) first = first.previousSibling
    const block = leaf.ownerDocument.createElement('div')
    first.parentNode?.insertBefore(block, first)
    let next: Node | null = first
    while (isInlineSibling(next)) {
        const following: Node | null = next.nextSibling
        block.append(next)
        next = following
    }
    return block
}

/** Hojas sobre las que actúa un cambio: la selección o, con el cursor, su párrafo. */
function resolveTargets(root: HTMLElement, offsets: TextOffsets): Leaf[] {
    if (offsets.start !== offsets.end) return splitSelectedLeaves(root, expandToVariables(root, offsets))
    let position = 0
    const leaves = getLeaves(root)
    const caretLeaf = leaves.find(leaf => {
        position += leafLength(leaf)
        return offsets.start <= position
    }) ?? leaves.at(-1)
    return caretLeaf ? getLeaves(ensureBlock(caretLeaf, root)) : []
}

function styleSignature(element: HTMLElement): string {
    return Array.from(element.attributes).map(attribute => `${attribute.name}=${attribute.value}`).sort().join('|')
}

export function tidy(root: HTMLElement) {
    Array.from(root.querySelectorAll('span')).forEach(span => {
        if (!span.getAttribute('style')) span.removeAttribute('style')
        if (span.attributes.length === 0 || getLeaves(span).length === 0) unwrap(span)
    })
    Array.from(root.querySelectorAll('div, p')).forEach(node => {
        if (!node.querySelector('img, svg') && getLeaves(node).length === 0) node.remove()
    })
    root.normalize()
    Array.from(root.querySelectorAll('span')).forEach(span => {
        if (!span.isConnected && !root.contains(span)) return
        if (span.classList.contains(VARIABLE_CLASS)) return
        let next = span.nextSibling
        while (
            next && next.nodeType === 1 && (next as HTMLElement).tagName === 'SPAN'
            && styleSignature(next as HTMLElement) === styleSignature(span)
        ) {
            span.append(...Array.from(next.childNodes))
            next.remove()
            next = span.nextSibling
        }
    })
    root.normalize()
}

/** Un párrafo de un solo tamaño lo lleva en el párrafo, para que el interlineado lo respete. */
function hoistFontSize(root: HTMLElement, leaves: Leaf[], base: TextFormat) {
    const blocks = new Set(leaves.filter(leaf => root.contains(leaf)).map(leaf => ensureBlock(leaf, root)))
    blocks.forEach(block => {
        const sizes = new Set(getLeaves(block).map(leaf => readFontSize(ancestorsOf(leaf, root), base.fontSize)))
        if (sizes.size !== 1) return
        const [size] = sizes
        Array.from(block.querySelectorAll<HTMLElement>('*')).forEach(element => removeOwn(element, 'fontSize'))
        removeOwn(block, 'fontSize')
        if (readFontSize(ancestorsOf(block, root), base.fontSize) !== size) block.style.fontSize = `${size}pt`
    })
}

function formatInline<K extends InlineTextProp>(
    root: HTMLElement, targets: Leaf[], base: TextFormat, prop: K, update: FormatUpdate<K>, sizeOnParagraph = true,
) {
    const targetSet = new Set(targets)
    const holders = new Set(targets.flatMap(leaf => ancestorsOf(leaf, root)).filter(element => ownValue(element, prop) !== undefined))
    const removable = [...holders].filter(holder => (
        !isBlock(holder) || prop === 'underline' || getLeaves(holder).every(leaf => targetSet.has(leaf))
    ))
    const affected = new Set<Leaf>([...targets, ...removable.flatMap(getLeaves)])
    const nextByLeaf = new Map([...affected].map(leaf => {
        const current = readValue(ancestorsOf(leaf, root), prop, base)
        return [leaf, targetSet.has(leaf) ? update(current) : current] as const
    }))
    removable.forEach(holder => removeOwn(holder, prop))
    nextByLeaf.forEach((value, leaf) => {
        if (readValue(ancestorsOf(leaf, root), prop, base) !== value) setLeafStyle(leaf, root, prop, value)
    })
    if (prop === 'fontSize' && sizeOnParagraph) hoistFontSize(root, targets, base)
}

function formatBlocks<K extends BlockTextProp>(root: HTMLElement, targets: Leaf[], base: TextFormat, prop: K, update: FormatUpdate<K>) {
    const blocks = new Set(targets.map(leaf => ensureBlock(leaf, root)))
    const nextByBlock = new Map([...blocks].map(block => [block, update(readValue([block, ...ancestorsOf(block, root)], prop, base))] as const))
    nextByBlock.forEach((value, block) => {
        Array.from(block.querySelectorAll<HTMLElement>('*')).forEach(element => removeOwn(element, prop))
        removeOwn(block, prop)
        if (readValue(ancestorsOf(block, root), prop, base) !== value) {
            block.style.setProperty(CSS_NAME[prop], toCss(prop, value))
        }
    })
}

const isBlockProp = (prop: TextProp): prop is BlockTextProp => prop === 'lineHeight' || prop === 'textAlign'

function formatLeaves<K extends TextProp>(root: HTMLElement, targets: Leaf[], base: TextFormat, prop: K, update: FormatUpdate<K>) {
    if (targets.length === 0) return
    if (isBlockProp(prop)) formatBlocks(root, targets, base, prop, update as unknown as FormatUpdate<typeof prop>)
    else formatInline(root, targets, base, prop as InlineTextProp, update as unknown as FormatUpdate<InlineTextProp>)
}

/** Aplica un cambio a la selección. Los offsets siguen siendo válidos después. */
export function formatSelection<K extends TextProp>(
    root: HTMLElement, offsets: TextOffsets, base: TextFormat, prop: K, update: FormatUpdate<K>,
) {
    formatLeaves(root, resolveTargets(root, offsets), base, prop, update)
    tidy(root)
}

/**
 * Aplica un cambio a toda la caja. Si el resultado es uniforme, queda en la caja
 * (`nextBase`) y el HTML se limpia; si hay tamaños mezclados, se conservan.
 */
export function formatWholeBox<K extends TextProp>(
    root: HTMLElement, base: TextFormat, prop: K, update: FormatUpdate<K>,
): TextFormat {
    const leaves = getLeaves(root)
    if (prop === 'underline') {
        formatLeaves(root, leaves, base, prop, update)
        tidy(root)
        return base
    }
    const values = new Map(leaves.map(leaf => [leaf, update(readValue(ancestorsOf(leaf, root), prop, base))] as const))
    const distinct = new Set(values.values())
    const nextBase: TextFormat = { ...base, [prop]: distinct.size === 1 ? [...distinct][0] : update(base[prop]) }
    Array.from(root.querySelectorAll<HTMLElement>('*')).forEach(element => removeOwn(element, prop))
    if (distinct.size > 1) {
        distinct.forEach(value => {
            const matching = leaves.filter(leaf => values.get(leaf) === value && root.contains(leaf))
            formatLeaves(root, matching, nextBase, prop, () => value)
        })
    }
    tidy(root)
    return nextBase
}

export function readFormat(root: HTMLElement, offsets: TextOffsets | null, base: TextFormat): TextFormatState {
    const leaves = getLeaves(root)
    const spans = leaves.reduce<{ leaf: Leaf; start: number; end: number }[]>((list, leaf) => {
        const start = list.at(-1)?.end ?? 0
        return [...list, { leaf, start, end: start + leafLength(leaf) }]
    }, [])
    const selected = !offsets
        ? spans
        : offsets.start === offsets.end
            ? spans.filter(span => offsets.start <= span.end).slice(0, 1)
            : spans.filter(span => span.start < offsets.end && span.end > offsets.start)
    const chains = (selected.length > 0 ? selected : spans.slice(-1)).map(span => ancestorsOf(span.leaf, root))
    const first = chains[0] ?? []
    return {
        fontSize: readValue(first, 'fontSize', base),
        fontWeight: readValue(first, 'fontWeight', base),
        fontStyle: readValue(first, 'fontStyle', base),
        underline: readValue(first, 'underline', base),
        letterSpacing: readValue(first, 'letterSpacing', base),
        lineHeight: readValue(first, 'lineHeight', base),
        textAlign: readValue(first, 'textAlign', base),
        mixedFontSize: new Set(chains.map(chain => readValue(chain, 'fontSize', base))).size > 1,
    }
}

const INLINE_PROPS: InlineTextProp[] = ['fontSize', 'fontWeight', 'fontStyle', 'underline', 'letterSpacing']

/**
 * Reescribe el formato acumulado con el mínimo de etiquetas, conservando los valores.
 * Puede cambiar alturas de línea: quien la use debe comprobar que se vea igual.
 * Con `sizeOnParagraph` en false, el tamaño queda en el texto y el párrafo conserva su altura.
 */
export function simplifyContent(root: HTMLElement, base: TextFormat, sizeOnParagraph = true) {
    INLINE_PROPS.forEach(prop => {
        const leaves = getLeaves(root)
        const values = new Map(leaves.map(leaf => [leaf, readValue(ancestorsOf(leaf, root), prop, base)] as const))
        Array.from(root.querySelectorAll<HTMLElement>('*')).forEach(element => removeOwn(element, prop))
        new Set(values.values()).forEach(value => {
            const matching = leaves.filter(leaf => values.get(leaf) === value && root.contains(leaf))
            formatInline(root, matching, base, prop, () => value as never, sizeOnParagraph)
        })
    })
    tidy(root)
}

/** Deja texto y variables sin ningún formato propio, conservando los párrafos. */
export function clearWholeBox(root: HTMLElement) {
    const props: TextProp[] = ['fontSize', 'fontWeight', 'fontStyle', 'underline', 'letterSpacing', 'lineHeight', 'textAlign']
    props.forEach(prop => {
        Array.from(root.querySelectorAll<HTMLElement>('*')).forEach(element => removeOwn(element, prop))
    })
    tidy(root)
}

export function clearSelection(root: HTMLElement, offsets: TextOffsets, base: TextFormat) {
    const props: TextProp[] = ['fontSize', 'fontWeight', 'fontStyle', 'underline', 'letterSpacing', 'lineHeight', 'textAlign']
    props.forEach(prop => formatSelection(root, offsets, base, prop, () => base[prop]))
}

export function createVariableNode(doc: Document, key: string): HTMLElement {
    const span = doc.createElement('span')
    span.className = VARIABLE_CLASS
    span.setAttribute('data-variable', key)
    span.textContent = `{${key}}`
    span.style.cssText = 'user-select:all; display:inline !important; white-space:pre-wrap; vertical-align:baseline; margin:0 1px;'
    return span
}

/** Dentro del editor una variable se selecciona y se borra como una sola pieza. */
export function lockVariables(root: HTMLElement) {
    root.querySelectorAll<HTMLElement>(`.${VARIABLE_CLASS}`).forEach(node => {
        if (/^\{[^{}]+\}$/.test(node.textContent || '')) node.setAttribute('contenteditable', 'false')
    })
}
