'use client'

import React from 'react'
import Image from 'next/image'
import { getTextFontCssStack } from '@/lib/templates/templateTypography'
import { resolveCssTextTransform } from '@/lib/templates/textTransforms'
import { getRectangleStyle, type RectangleAppearance } from '@/lib/templates/rectangleStyle'
import QrCodeElement from '@/components/export/QrCodeElement'
const PIXELS_PER_MM = 4

interface TemplateElement extends Omit<RectangleAppearance, 'borderStyle'> {
    id?: string
    type?: string
    x?: number
    y?: number
    width?: number
    height?: number
    fontSize?: number
    fontWeight?: string
    fontStyle?: string
    textFontFamily?: string
    color?: string
    backgroundColor?: string
    textTransform?: string
    content?: string
    verticalAlign?: string
    textRotation?: 0 | 90 | 180 | 270
    textAlign?: React.CSSProperties['textAlign']
    lineHeight?: number
    letterSpacing?: number
    groupId?: string
    groupGapMM?: number
    groupAlign?: string
    groupWrap?: boolean
    barcodeSvg?: string
    barcodeError?: string
    barcodeOrientation?: string
    qrSvg?: string | null
    qrError?: string | null
    qrValue?: string | null
    qrHidden?: boolean | null
    lineOrientation?: string
    borderStyle?: string
    borderWidth?: number
    resolvedSrc?: string
    iconSizeMM?: number
    captionGapMM?: number
    caption?: string
    captionFontSize?: number
    captionTextAlign?: React.CSSProperties['textAlign']
}

function AutoScalingText({ el }: { el: TemplateElement }) {
    const textRef = React.useRef<HTMLDivElement>(null)
    const [adjustedFontSize, setAdjustedFontSize] = React.useState(el.fontSize || 12)
    const [isScaling, setIsScaling] = React.useState(true)

    React.useEffect(() => {
        const check = () => {
            if (!textRef.current) {
                setIsScaling(false)
                return
            }
            const container = textRef.current.parentElement
            if (!container) {
                setIsScaling(false)
                return
            }

            // Comprobación de desbordamiento con tolerancia
            const hasOverflow = (textRef.current.scrollHeight > container.clientHeight + 4) || 
                               (textRef.current.scrollWidth > container.clientWidth + 4)
            
            if (hasOverflow && adjustedFontSize > 5) {
                setAdjustedFontSize((prev: number) => Math.max(5, prev - 0.5))
                setIsScaling(true)
            } else {
                setIsScaling(false)
            }
        }
        
        // Pequeño delay para asegurar que el DOM esté listo
        let frame: number | undefined
        let active = true
        void document.fonts.ready.then(() => {
            if (active) frame = requestAnimationFrame(check)
        })
        return () => {
            active = false
            if (frame !== undefined) cancelAnimationFrame(frame)
        }
    }, [adjustedFontSize, el.content])

    const vAlign = el.verticalAlign === 'top' ? 'flex-start' : el.verticalAlign === 'bottom' ? 'flex-end' : 'center'

    return (
        <div 
            className="w-full h-full flex flex-col pointer-events-none overflow-hidden"
            style={{ justifyContent: vAlign }}
            data-scaling={isScaling ? "true" : "false"}
        >
            <div 
                ref={textRef}
                style={{
                    textAlign: el.textAlign || 'left',
                    width: '100%',
                    wordBreak: 'break-word',
                    whiteSpace: 'pre-wrap',
                    padding: '0 2px',
                    fontSize: `${adjustedFontSize}pt`,
                    lineHeight: el.lineHeight || 1.2,
                    letterSpacing: el.letterSpacing ? `${el.letterSpacing}em` : undefined
                }}
            >
                {el.content && (typeof el.content === 'string' && (el.content.includes('<') || el.content.includes('&nbsp;'))) ? (
                    <div dangerouslySetInnerHTML={{ __html: el.content }} />
                ) : (
                    el.content
                )}
            </div>
        </div>
    )
}

function AutoScalingIconContent({ el }: { el: TemplateElement }) {
    const containerRef = React.useRef<HTMLDivElement>(null)
    const [adjustedCaptionFontSize, setAdjustedCaptionFontSize] = React.useState(el.captionFontSize || 6.5)
    const [isScaling, setIsScaling] = React.useState(true)

    React.useEffect(() => {
        const check = () => {
            if (!containerRef.current) {
                setIsScaling(false)
                return
            }
            // Comprobación de desbordamiento
            const hasOverflow = (containerRef.current.scrollHeight > containerRef.current.clientHeight + 4) || 
                               (containerRef.current.scrollWidth > containerRef.current.clientWidth + 4)
            
            if (hasOverflow && adjustedCaptionFontSize > 4) {
                setAdjustedCaptionFontSize((prev: number) => Math.max(4, prev - 0.5))
                setIsScaling(true)
            } else {
                setIsScaling(false)
            }
        }
        
        const timer = setTimeout(() => requestAnimationFrame(check), 50)
        return () => clearTimeout(timer)
    }, [adjustedCaptionFontSize, el.caption])

    const sizePx = (el.iconSizeMM || 15) * PIXELS_PER_MM
    const gapPx = (el.captionGapMM ?? 2) * PIXELS_PER_MM
    const vAlign = el.verticalAlign === 'top' ? 'flex-start' : el.verticalAlign === 'middle' ? 'center' : 'flex-end'
    const resolvedSrc = el.resolvedSrc

    if (!resolvedSrc) {
        return null
    }

    return (
        <div 
            ref={containerRef}
            className="w-full h-full flex flex-col pointer-events-none p-1 overflow-hidden"
            style={{ alignItems: 'center', justifyContent: vAlign }}
            data-scaling={isScaling ? "true" : "false"}
        >
            <Image
                src={resolvedSrc}
                alt="icon"
                width={sizePx}
                height={sizePx}
                unoptimized
                style={{
                    width: `${sizePx}px`,
                    height: `${sizePx}px`,
                    objectFit: 'contain',
                }}
            />
            {el.caption && (
                <div 
                    style={{ 
                        marginTop: `${gapPx}px`,
                        fontSize: `${adjustedCaptionFontSize}pt`,
                        textAlign: el.captionTextAlign || 'center',
                        wordBreak: 'break-word',
                        whiteSpace: 'pre-wrap',
                        width: '100%'
                    }}
                >
                    <span dangerouslySetInnerHTML={{ __html: el.caption }} />
                </div>
            )}
        </div>
    )
}

export default function DocumentRenderSurface({ 
    elements, 
    width, 
    height,
    templateFontFamily,
}: { 
    elements: TemplateElement[], 
    width: number, 
    height: number
    templateFontFamily?: string
}) {
    const rootElements = elements.filter(el => !el.groupId)

    const renderElementInner = (el: TemplateElement) => {
        if (el.type === 'barcode') {
            if (!el.barcodeSvg) {
                return (
                    <div className="w-full h-full bg-slate-800 pointer-events-none text-white flex items-center justify-center opacity-70 overflow-hidden" style={{ fontSize: '6pt' }}>
                        ||| BARCODE {el.barcodeError ? `(Error: ${el.barcodeError})` : ''} |||
                    </div>
                )
            }
            const isVertical = el.barcodeOrientation === 'vertical'
            if (isVertical && el.height != null && el.width != null) {
                const h = el.height
                const w = el.width
                return (
                    <div className="w-full h-full pointer-events-none overflow-hidden bg-transparent flex items-center justify-center">
                        <div
                            className="flex items-center justify-center bg-transparent shrink-0"
                            style={{
                                width: `${h}px`,
                                height: `${w}px`,
                                transform: 'rotate(90deg)',
                                transformOrigin: 'center',
                            }}
                            dangerouslySetInnerHTML={{ __html: el.barcodeSvg }}
                        />
                    </div>
                )
            }
            return (
                <div className="w-full h-full pointer-events-none overflow-hidden bg-transparent flex items-center justify-center">
                    <div
                        className="w-full h-full flex items-center justify-center bg-transparent"
                        dangerouslySetInnerHTML={{ __html: el.barcodeSvg }}
                    />
                </div>
            )
        }

        if (el.type === 'document_qr') {
            if (el.qrHidden) {
                return <div className="w-full h-full pointer-events-none" />
            }

            return <QrCodeElement el={el} className="pointer-events-none" />
        }

        if (el.type === 'dashed_line') {
            const orientation = (el.lineOrientation || 'horizontal') as 'horizontal' | 'vertical'
            const borderStyle = (el.borderStyle || 'solid') as React.CSSProperties['borderLeftStyle']
            return (
                <div
                    className="w-full h-full"
                    style={{
                        ...(orientation === 'vertical'
                            ? {
                                borderLeftStyle: borderStyle,
                                borderLeftWidth: el.borderWidth || 2,
                                height: '100%',
                                width: 0,
                                margin: '0 auto',
                            }
                            : {
                                borderBottomStyle: borderStyle,
                                borderBottomWidth: el.borderWidth || 2,
                                height: 0,
                                width: '100%',
                                margin: 'auto 0',
                            }),
                        borderColor: el.color || '#334155',
                        alignSelf: 'center'
                    }}
                />
            )
        }

        if (el.type === 'image') {
            const src = el.resolvedSrc
            if (src && !src.includes('undefined') && src !== 'null') {
                return (
                    <div className="w-full h-full flex flex-col pointer-events-none p-1" style={{ alignItems: 'center', justifyContent: 'center' }}>
                        <Image
                            src={src}
                            alt=""
                            width={Math.max(1, Math.round(el.width || 1))}
                            height={Math.max(1, Math.round(el.height || 1))}
                            unoptimized
                            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                        />
                    </div>
                )
            }
            return <div className="w-full h-full pointer-events-none" />
        }

        if (el.type === 'dynamic_image') {
            if (!el.resolvedSrc) {
                return <div className="w-full h-full pointer-events-none" />
            }
            return <AutoScalingIconContent el={el} />
        }

        // text and dynamic_text
        if (el.type === 'text' || el.type === 'dynamic_text') {
            const vertical = el.textRotation === 90 || el.textRotation === 270
            return (
                <div style={{ position: 'absolute', left: '50%', top: '50%', width: vertical ? el.height : el.width, height: vertical ? el.width : el.height, transform: `translate(-50%, -50%) rotate(${el.textRotation || 0}deg)` }}>
                    <AutoScalingText key={getTextFontCssStack(templateFontFamily, el.textFontFamily)} el={el} />
                </div>
            )
        }

        return null
    }

    const renderElement = (el: TemplateElement) => {
        const isText = el.type === 'text' || el.type === 'dynamic_text'
        const style: React.CSSProperties = {
            position: 'absolute',
            left: `${el.x}px`,
            top: `${el.y}px`,
            width: `${el.width}px`,
            height: `${el.height}px`,
            fontSize: isText ? undefined : `${el.fontSize || 14}pt`, // AutoScalingText maneja su propia fuente
            fontWeight: el.fontWeight || 'normal',
            fontStyle: el.fontStyle || 'normal',
            fontFamily: getTextFontCssStack(templateFontFamily, isText ? el.textFontFamily : undefined),
            color: el.color || '#000000',
            backgroundColor: el.type === 'icon_group' ? 'transparent' : (el.backgroundColor || 'transparent'),
            ...(el.type === 'rectangle' ? getRectangleStyle({ ...el, borderStyle: el.borderStyle === 'dashed' || el.borderStyle === 'dotted' ? el.borderStyle : 'solid' }) : {}),
            textTransform: resolveCssTextTransform(el.textTransform),
            overflow: 'hidden'
        }

        return (
            <div key={el.id} style={style}>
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
                            if (!child.resolvedSrc && child.type === 'dynamic_image') return null;
                            return (
                                <div 
                                    key={child.id}
                                    className="relative flex items-center justify-center shrink-0"
                                    style={{ width: `${child.width}px`, height: `${child.height}px` }}
                                >
                                    {renderElementInner(child)}
                                </div>
                            )
                        })}
                    </div>
                ) : (
                    renderElementInner(el)
                )}
            </div>
        )
    }

    return (
        <div 
            id="label-canvas"
            data-export-canvas="true"
            style={{
                position: 'relative',
                width: `${width}px`,
                height: `${height}px`,
                backgroundColor: '#ffffff',
                boxSizing: 'border-box',
                overflow: 'hidden'
            }}
        >
            {rootElements.map(el => renderElement(el))}
        </div>
    )
}
