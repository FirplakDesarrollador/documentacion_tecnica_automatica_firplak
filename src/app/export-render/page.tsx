'use client'

import { createPortal } from 'react-dom'
import React, { useEffect, useState, type ComponentProps } from 'react'
import DocumentRenderSurface from '@/components/export/DocumentRenderSurface'
import { TEMPLATE_PAGES } from '@/lib/templates/templatePages'

interface ExportPayload {
    elements: ComponentProps<typeof DocumentRenderSurface>['elements']
    width: number
    height: number
    templateFontFamily?: string
    /** Solo el PDF de una ficha con hoja 2 lo envía. */
    pageCount?: number
}

export default function ExportRenderPage() {
    const [payload, setPayload] = useState<ExportPayload | null>(null)

    useEffect(() => {
        // En cliente, intentamos recuperar la data de localStorage o del window
        // Esto será seteado por Puppeteer antes del render o por un script en route.ts
        try {
            const dataStr = window.localStorage.getItem('__EXPORT_DATA__')
            if (dataStr) {
                // eslint-disable-next-line react-hooks/set-state-in-effect
                setPayload(JSON.parse(dataStr))
            } else {
                // Alternativa: Si viene por query params pero es inseguro para JSONs largos.
                // Usaremos localStorage.
            }
        } catch (e) {
            console.error('Error loading export data', e)
        }
    }, [])

    useEffect(() => {
        if (!payload) return

        // Función que evalúa si el documento terminó de montar sus físicas
        // Función que evalúa si el documento terminó de montar sus físicas y escalado
        const checkReadyStatus = () => {
            const images = Array.from(document.querySelectorAll('img'))
            
            // 1. Promesa para imágenes (iconos, recursos)
            const imagesPromise = Promise.all(images.map(img => {
                if (img.complete) return Promise.resolve()
                return new Promise((resolve) => {
                    img.addEventListener('load', resolve)
                    img.addEventListener('error', resolve) 
                })
            }))

            // 2. Promesa para el auto-escalado de texto
            const scalingPromise = new Promise((resolve) => {
                const checkScaling = () => {
                    const scalingElements = document.querySelectorAll('[data-scaling="true"]')
                    if (scalingElements.length === 0) {
                        resolve(null)
                    } else {
                        setTimeout(checkScaling, 100)
                    }
                }
                checkScaling()

                // Timeout de seguridad de 3 segundos
                setTimeout(() => resolve(null), 3000)
            })

            // 3. Esperar ambas y disparar señal
            Promise.all([imagesPromise, scalingPromise]).then(() => {
                requestAnimationFrame(() => {
                    setTimeout(() => {
                        ;(window as unknown as { __DOCUMENT_RENDER_READY__?: boolean }).__DOCUMENT_RENDER_READY__ = true
                    }, 200) // Margen extra para repintado final
                })
            })
        }

        checkReadyStatus()
    }, [payload])

    if (!payload) {
        return <div className="p-4 text-slate-400">Esperando datos para renderizar...</div>
    }

    if (payload.pageCount === 2) {
        // El layout ocupa una sola pantalla y recortaría la hoja 2: las hojas van directo en body.
        return createPortal(
            <div data-export-pages style={{ background: '#fff' }}>
                <style>{'body > *:not([data-export-pages]) { display: none !important; }'}</style>
                {TEMPLATE_PAGES.map(page => (
                    <div key={page} style={{ height: payload.height, overflow: 'hidden', breakAfter: page === 1 ? 'page' : 'auto' }}>
                        <DocumentRenderSurface
                            elements={payload.elements}
                            width={payload.width}
                            height={payload.height}
                            templateFontFamily={payload.templateFontFamily}
                            page={page}
                        />
                    </div>
                ))}
            </div>,
            document.body,
        )
    }

    return (
        <div style={{ width: '100vw', height: '100vh', display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-start', background: '#fff' }}>
            <DocumentRenderSurface 
                elements={payload.elements}
                width={payload.width} 
                height={payload.height} 
                templateFontFamily={payload.templateFontFamily}
            />
        </div>
    )
}
