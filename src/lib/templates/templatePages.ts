/**
 * Hojas de una plantilla. Solo las fichas técnicas usan la hoja 2.
 * Un elemento sin `pageNumber` (todas las plantillas anteriores) va en la hoja 1.
 */

export const TEMPLATE_PAGES = [1, 2] as const
export type TemplatePage = typeof TEMPLATE_PAGES[number]

type PagedElement = { id?: unknown; groupId?: unknown; pageNumber?: unknown }

function readOwnPage(element: unknown): TemplatePage {
    return (element as PagedElement | null)?.pageNumber === 2 ? 2 : 1
}

/** Los iconos de una fila automática siempre van en la hoja de su fila. */
export function getPageElements<T>(elements: T[], page: TemplatePage): T[] {
    if (!elements.some(element => readOwnPage(element) === 2)) return page === 1 ? elements : []
    const rowPages = new Map(elements.map(element => [(element as PagedElement).id, readOwnPage(element)]))
    return elements.filter(element => {
        const groupId = (element as PagedElement).groupId
        return ((groupId ? rowPages.get(groupId) : undefined) ?? readOwnPage(element)) === page
    })
}

export function getTemplatePageCount(elements: unknown[]): TemplatePage {
    return getPageElements(elements, 2).length > 0 ? 2 : 1
}

/** La hoja 1 se guarda sin el campo, para que las plantillas de una hoja no cambien. */
export function placeOnPage<T extends object>(element: T, page: TemplatePage): T {
    const placed: T & { pageNumber?: TemplatePage } = { ...element }
    if (page === 1) delete placed.pageNumber
    else placed.pageNumber = page
    return placed
}

/** Aplica un cambio de orden solo entre los elementos de una hoja. */
export function updatePageElements<T>(elements: T[], page: TemplatePage, update: (pageElements: T[]) => T[]): T[] {
    const pageElements = getPageElements(elements, page)
    if (pageElements.length === elements.length) return update(elements)
    const onPage = new Set(pageElements)
    return [...elements.filter(element => !onPage.has(element)), ...update(pageElements)]
}
