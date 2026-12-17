/**
 * Impresión por el diálogo del sistema (plantillas sin agente 3nStar).
 *
 * Regla de negocio: el módulo de impresión imprime o falla con un error visible;
 * nunca descarga archivos. Por eso se usa un iframe propio con imágenes: no depende
 * de ventanas emergentes ni del visor de PDF, que pueden terminar en una descarga.
 */
export type BrowserPrintSheet = {
  blob: Blob
  copies: number
}

export type BrowserPrintSize = {
  widthMm: number
  heightMm: number
}

const PRINT_FRAME_ID = 'samigen-print-frame'

let releaseActiveFrame: (() => void) | null = null

export function buildPrintPageCss({ widthMm, heightMm }: BrowserPrintSize): string {
  if (!(widthMm > 0) || !(heightMm > 0)) {
    throw new Error('La plantilla no tiene dimensiones validas para imprimir.')
  }

  return [
    `@page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }`,
    'html, body { margin: 0; padding: 0; background: #fff; }',
    `.sheet { width: ${widthMm}mm; height: ${heightMm}mm; overflow: hidden; break-after: page; break-inside: avoid; }`,
    '.sheet:last-child { break-after: auto; }',
    '.sheet img { display: block; width: 100%; height: 100%; }',
  ].join('\n')
}

function createPrintFrame(): HTMLIFrameElement {
  const frame = document.createElement('iframe')
  frame.id = PRINT_FRAME_ID
  frame.title = 'Documento de impresión'
  frame.setAttribute('aria-hidden', 'true')
  // No usar display:none: algunos navegadores imprimen la hoja en blanco.
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'
  document.body.appendChild(frame)
  return frame
}

/** Abre un único diálogo de impresión con todas las hojas, en orden y al tamaño físico indicado. */
export async function printSheetsInBrowser(sheets: BrowserPrintSheet[], size: BrowserPrintSize): Promise<void> {
  if (sheets.length === 0) return

  const css = buildPrintPageCss(size)
  releaseActiveFrame?.()

  const frame = createPrintFrame()
  const objectUrls: string[] = []
  const release = () => {
    objectUrls.forEach(url => URL.revokeObjectURL(url))
    frame.remove()
    if (releaseActiveFrame === release) releaseActiveFrame = null
  }
  releaseActiveFrame = release

  try {
    const frameWindow = frame.contentWindow
    const frameDocument = frame.contentDocument
    if (!frameWindow || !frameDocument) {
      throw new Error('El navegador no pudo preparar la impresion.')
    }

    const style = frameDocument.createElement('style')
    style.textContent = css
    frameDocument.head.appendChild(style)

    const images: HTMLImageElement[] = []
    for (const sheet of sheets) {
      const url = URL.createObjectURL(sheet.blob)
      objectUrls.push(url)

      for (let copy = 0; copy < sheet.copies; copy += 1) {
        const container = frameDocument.createElement('div')
        container.className = 'sheet'
        const image = frameDocument.createElement('img')
        image.src = url
        container.appendChild(image)
        frameDocument.body.appendChild(container)
        images.push(image)
      }
    }

    try {
      await Promise.all(images.map(image => image.decode()))
    } catch {
      throw new Error('No se pudo cargar el documento generado para imprimir.')
    }

    frameWindow.addEventListener('afterprint', release, { once: true })
    frameWindow.focus()
    frameWindow.print()
  } catch (error) {
    release()
    throw error
  }
}
