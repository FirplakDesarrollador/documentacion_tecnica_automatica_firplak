export type RectangleBounds = { x: number; y: number; width: number; height: number }

function clamp(value: number, minimum: number, maximum: number) {
    return Math.min(Math.max(value, minimum), maximum)
}

export function moveRectangleWithinCanvas(rect: RectangleBounds, x: number, y: number, canvasWidth: number, canvasHeight: number): RectangleBounds {
    const width = Math.min(rect.width, canvasWidth)
    const height = Math.min(rect.height, canvasHeight)
    return { x: Math.round(clamp(x, 0, canvasWidth - width)), y: Math.round(clamp(y, 0, canvasHeight - height)), width, height }
}

export function resizeRectangleWithinCanvas(rect: RectangleBounds, handle: string, dx: number, dy: number, canvasWidth: number, canvasHeight: number): RectangleBounds {
    let left = clamp(rect.x, 0, canvasWidth - 2)
    let top = clamp(rect.y, 0, canvasHeight - 2)
    let right = clamp(rect.x + rect.width, left + 2, canvasWidth)
    let bottom = clamp(rect.y + rect.height, top + 2, canvasHeight)
    if (handle.includes('w')) left = clamp(rect.x + dx, 0, right - 2)
    if (handle.includes('e')) right = clamp(rect.x + rect.width + dx, left + 2, canvasWidth)
    if (handle.includes('n')) top = clamp(rect.y + dy, 0, bottom - 2)
    if (handle.includes('s')) bottom = clamp(rect.y + rect.height + dy, top + 2, canvasHeight)
    const x = Math.round(left)
    const y = Math.round(top)
    return { x, y, width: Math.round(right) - x, height: Math.round(bottom) - y }
}
