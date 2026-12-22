'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
    Package,
    Menu,
    ChevronLeft,
    ChevronRight,
    LogOut,
    Loader2,
    RefreshCw,
    X,
} from 'lucide-react'

import { useCallback, useEffect, useRef, useState } from 'react'

import pkg from '../../../package.json'
import { getNamingWorkStatusAction, processPendingNamingWorkAction, type NamingWorkStatus } from '@/app/naming/actions'
import { SidebarNavigation } from '@/components/layout/sidebar-navigation'
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Toaster } from '@/components/ui/sonner'
import { resolveModuleNavigationTree } from '@/lib/navigation/moduleHierarchy'
import { cn } from '@/lib/utils'
import { GENERATE_LAST_URL_STORAGE_KEY, normalizeGenerateLastUrl } from '@/lib/navigation/generateLastUrl'
import { type Permission, type UserRole } from '@/types/auth'
import { createClient } from '@/utils/supabase/client'

type SidebarAccess = {
    user: {
        id: string
        email: string | null
    } | null
    role: UserRole
    roleLabel: string
    permissions: Permission[]
    isAuthenticated: boolean
    isAdmin: boolean
    homePath: string
}

function getUserInitials(email: string | null, roleLabel: string) {
    const source = (email || roleLabel).trim()
    if (!source) return 'SG'

    const parts = source.split(/[\s@._-]+/).filter(Boolean)
    const first = parts[0]?.[0] || 'S'
    const second = parts[1]?.[0] || parts[0]?.[1] || 'G'
    return `${first}${second}`.toUpperCase()
}

function isStandaloneRoute(pathname: string | null) {
    return pathname?.startsWith('/export-render') || pathname === '/login' || pathname?.startsWith('/auth')
}

type SidebarFooterProps = {
    canManageNaming: boolean
    namingStatus: NamingWorkStatus | null
    namingBusy: boolean
    namingAutoProcessing: boolean
    userInitials: string
    userEmail: string | null
    roleLabel: string
    isCollapsed: boolean
    onProcessNamingWork: () => void
    onSignOut: () => void
}

/** Shared by the desktop sidebar and the mobile drawer so both always expose the same account actions. */
function SidebarFooter({
    canManageNaming,
    namingStatus,
    namingBusy,
    namingAutoProcessing,
    userInitials,
    userEmail,
    roleLabel,
    isCollapsed,
    onProcessNamingWork,
    onSignOut,
}: SidebarFooterProps) {
    const activeNamingJob = namingStatus?.activeJobs[0] ?? null
    const namingHasWork = Boolean(namingStatus?.hasWork)
    const namingTotal = activeNamingJob?.total_count || namingStatus?.staleTotal || 0
    const namingProcessed = activeNamingJob?.processed_count || 0
    const namingIsProcessing = namingBusy || namingAutoProcessing
    const namingBadgeClass = namingHasWork
        ? 'text-amber-500/90'
        : 'text-emerald-500/90'
    const namingDotClass = namingHasWork
        ? 'bg-amber-500 animate-pulse'
        : 'bg-emerald-500'

    return (
        <div className="mt-auto shrink-0 border-t border-white/10 bg-black/5 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {canManageNaming && (
                isCollapsed ? (
                    <button
                        type="button"
                        onClick={onProcessNamingWork}
                        disabled={namingIsProcessing || !namingHasWork}
                        title={namingHasWork ? 'Aplicar nomenclatura pendiente' : 'Nomenclatura al dia'}
                        className="flex flex-col items-center gap-0.5 rounded-md px-2 py-1.5 text-white/60 transition-colors hover:bg-white/10 disabled:cursor-default disabled:hover:bg-transparent"
                    >
                        {namingIsProcessing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                        ) : (
                            <div className={cn('h-1.5 w-1.5 rounded-full', namingDotClass)} />
                        )}
                        <span className={cn('text-[10px] font-bold uppercase', namingBadgeClass)}>NM</span>
                    </button>
                ) : (
                    <div className="w-full rounded-lg border border-white/10 bg-black/10 p-2.5">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-white/65">Nomenclatura</span>
                            <div className="flex items-center gap-1.5">
                                <div className={cn('h-1.5 w-1.5 rounded-full', namingDotClass)} />
                                <span className={cn('text-[10px] font-bold uppercase', namingBadgeClass)}>
                                    {namingIsProcessing ? 'Procesando' : (namingHasWork ? 'Pendiente' : 'Al dia')}
                                </span>
                            </div>
                        </div>
                        <div className="mt-1 text-[10px] text-white/45">
                            {namingHasWork
                                ? `${namingProcessed} / ${namingTotal} procesados${namingAutoProcessing ? ' - automatico' : ''}`
                                : 'Sin trabajos pendientes'}
                        </div>
                        {namingHasWork && (
                            <button
                                type="button"
                                onClick={onProcessNamingWork}
                                disabled={namingIsProcessing}
                                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[11px] font-semibold text-amber-200 transition-colors hover:bg-amber-500/20 disabled:opacity-70"
                            >
                                {namingIsProcessing ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                    <RefreshCw className="h-3 w-3" />
                                )}
                                {namingIsProcessing ? 'Procesando...' : 'Aplicar pendiente'}
                            </button>
                        )}
                    </div>
                )
            )}

            <div className={cn('flex flex-col gap-1', isCollapsed ? 'items-center' : 'gap-1.5')}>
                <div className={cn('flex cursor-default items-center rounded-lg border border-white/10 bg-black/10 transition-all', isCollapsed ? 'p-1.5 justify-center' : 'gap-3 p-3')}>
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-bold text-firplak-ivory ring-1 ring-white/15">
                        {userInitials}
                    </div>
                    {!isCollapsed && (
                        <div className="flex flex-col flex-1 overflow-hidden">
                            <span className="text-sm font-medium text-slate-300 truncate font-sans">{userEmail || 'Sesion autenticada'}</span>
                            <span className="truncate text-[11px] uppercase tracking-tight text-white/60">{roleLabel} • v{pkg.version}</span>
                        </div>
                    )}
                </div>

                <button
                    onClick={onSignOut}
                    className={cn(
                        'group flex items-center rounded-lg px-3 py-2 text-white/65 transition-all duration-200 hover:bg-red-500/10 hover:text-red-300',
                        isCollapsed ? 'justify-center' : 'gap-3'
                    )}
                    title={isCollapsed ? 'Cerrar sesion' : undefined}
                >
                    <LogOut className="h-4 w-4 shrink-0 transition-colors" />
                    {!isCollapsed && <span className="text-sm font-medium">Cerrar sesion</span>}
                </button>
            </div>
        </div>
    )
}

export function Sidebar({
    children,
    access,
    initialGenerateHref = '/generate',
}: {
    children: React.ReactNode
    access: SidebarAccess
    initialGenerateHref?: string
}) {
    const pathname = usePathname()
    const [isCollapsed, setIsCollapsed] = useState(false)
    const [mounted, setMounted] = useState(false)
    const [mobileMenuPathname, setMobileMenuPathname] = useState<string | null>(null)
    const [namingStatus, setNamingStatus] = useState<NamingWorkStatus | null>(null)
    const [namingBusy, setNamingBusy] = useState(false)
    const [namingAutoProcessing, setNamingAutoProcessing] = useState(false)
    const namingProcessingRef = useRef(false)

    const router = useRouter()
    const supabase = createClient()
    const hasVisibleNavigation = resolveModuleNavigationTree(access.permissions, access.isAdmin).length > 0
    const logoHref = access.homePath
    const roleLabel = access.roleLabel
    const userEmail = access.user?.email ?? null
    const userInitials = getUserInitials(userEmail, roleLabel)
    const canManageNaming = access.permissions.includes('action:naming:manage')
    useEffect(() => {
        const saved = localStorage.getItem('sidebar-collapsed')

        queueMicrotask(() => {
            setMounted(true)
            if (saved !== null) {
                setIsCollapsed(saved === 'true')
            }
        })
    }, [])
    const generateHref = mounted
        ? normalizeGenerateLastUrl(window.localStorage.getItem(GENERATE_LAST_URL_STORAGE_KEY)) ?? initialGenerateHref
        : initialGenerateHref

    const refreshNamingStatus = useCallback(async () => {
        if (!canManageNaming || isStandaloneRoute(pathname)) return
        try {
            const status = await getNamingWorkStatusAction()
            setNamingStatus(status)
        } catch (error) {
            console.error('refreshNamingStatus error:', error)
        }
    }, [canManageNaming, pathname])

    useEffect(() => {
        if (!mounted || !canManageNaming) return

        const initialId = window.setTimeout(() => {
            void refreshNamingStatus()
        }, 0)

        return () => {
            window.clearTimeout(initialId)
        }
    }, [canManageNaming, mounted, refreshNamingStatus])

    useEffect(() => {
        if (!mounted || !canManageNaming || !namingStatus?.hasWork || isStandaloneRoute(pathname)) return

        const intervalId = window.setInterval(() => {
            void refreshNamingStatus()
        }, 15000)

        return () => {
            window.clearInterval(intervalId)
        }
    }, [canManageNaming, mounted, namingStatus?.hasWork, pathname, refreshNamingStatus])

    const processNamingWork = useCallback(async (mode: 'auto' | 'manual' = 'manual') => {
        if (namingProcessingRef.current || !canManageNaming) return

        namingProcessingRef.current = true
        if (mode === 'manual') setNamingBusy(true)
        if (mode === 'auto') setNamingAutoProcessing(true)

        try {
            const result = await processPendingNamingWorkAction(5000)
            setNamingStatus(result.status)
        } catch (error) {
            console.error('processNamingWork error:', error)
        } finally {
            namingProcessingRef.current = false
            if (mode === 'manual') setNamingBusy(false)
            if (mode === 'auto') setNamingAutoProcessing(false)
        }
    }, [canManageNaming])

    useEffect(() => {
        if (!mounted || !canManageNaming || !namingStatus?.hasWork) return
        if (isStandaloneRoute(pathname)) return

        const initialId = window.setTimeout(() => {
            void processNamingWork('auto')
        }, 500)
        const intervalId = window.setInterval(() => {
            void processNamingWork('auto')
        }, 7000)

        return () => {
            window.clearTimeout(initialId)
            window.clearInterval(intervalId)
        }
    }, [canManageNaming, mounted, namingStatus?.hasWork, pathname, processNamingWork])

    const handleProcessNamingWork = async () => {
        if (!namingStatus?.hasWork) return
        await processNamingWork('manual')
    }

    const handleSignOut = async () => {
        await supabase.auth.signOut()
        router.push('/login')
        router.refresh()
    }

    const toggleSidebar = () => {
        const newState = !isCollapsed
        setIsCollapsed(newState)
        localStorage.setItem('sidebar-collapsed', String(newState))
    }

    if (!mounted) {
        return (
            <div className="flex h-dvh w-full bg-background font-sans opacity-0">
                <div className="hidden w-[260px] shrink-0 bg-sidebar lg:block" />
                <div className="flex-1" />
            </div>
        )
    }

    if (isStandaloneRoute(pathname)) {
        return <>{children}</>
    }

    const footerProps = {
        canManageNaming,
        namingStatus,
        namingBusy,
        namingAutoProcessing,
        userInitials,
        userEmail,
        roleLabel,
        onProcessNamingWork: handleProcessNamingWork,
        onSignOut: handleSignOut,
    }
    const isBuilderRoute = Boolean(pathname?.includes('/builder'))

    return (
        <>
            <div className="flex h-dvh w-full overflow-hidden bg-background font-sans">
                <div
                    className={cn(
                        'relative z-40 hidden shrink-0 flex-col border-r border-sidebar-border bg-sidebar shadow-[8px_0_32px_-24px_rgba(22,44,57,0.55)] transition-all duration-300 ease-in-out lg:flex',
                        isCollapsed ? 'w-[80px]' : 'w-[240px] xl:w-[260px]'
                    )}
                >
                    <div className="flex h-full min-h-0 flex-col">
                        <div className="flex h-16 items-center justify-between border-b border-white/10 px-6">
                            <Link href={logoHref} className={cn('flex items-center gap-3 font-bold tracking-tight text-sidebar-foreground transition-opacity hover:opacity-85', isCollapsed && 'justify-center px-0')}>
                                <div className="shrink-0 rounded-lg bg-white/10 p-2 text-firplak-ivory ring-1 ring-white/15">
                                    <Package className="h-5 w-5" />
                                </div>
                                {!isCollapsed && <span className="text-lg truncate">SamiGen</span>}
                            </Link>

                            {!isCollapsed && (
                                <button
                                    onClick={toggleSidebar}
                                    className="rounded-md p-1.5 text-white/55 transition-colors hover:bg-white/10 hover:text-white"
                                    title="Colapsar menu"
                                >
                                    <ChevronLeft className="h-4 w-4" />
                                </button>
                            )}
                            {isCollapsed && (
                                <button
                                    onClick={toggleSidebar}
                                    className="absolute -right-3 top-20 z-30 rounded-full border border-white/15 bg-sidebar-accent p-1 text-white shadow-lg transition-colors hover:bg-firplak-green"
                                    title="Expandir menu"
                                >
                                    <ChevronRight className="h-3 w-3" />
                                </button>
                            )}
                        </div>

                        <div className="min-h-0 flex-1 overflow-y-auto py-6">
                            {hasVisibleNavigation && (
                                <>
                                    <div className={cn('px-4 mb-2', isCollapsed && 'px-0 text-center')}>
                                        {!isCollapsed ? (
                                            <p className="text-xs font-semibold uppercase tracking-wider text-white/55">Menu principal</p>
                                        ) : (
                                            <div className="mx-4 my-2 h-px bg-white/10" />
                                        )}
                                    </div>
                                    <nav className="grid items-start gap-1 px-3 text-sm font-medium">
                                        <SidebarNavigation
                                            permissions={access.permissions}
                                            isAdmin={access.isAdmin}
                                            pathname={pathname}
                                            generateHref={generateHref}
                                            isCollapsed={isCollapsed}
                                            onExpandSidebar={isCollapsed ? toggleSidebar : undefined}
                                        />
                                    </nav>
                                </>
                            )}
                        </div>

                        <SidebarFooter {...footerProps} isCollapsed={isCollapsed} />
                    </div>
                </div>

                <div className="relative z-0 flex h-full min-w-0 flex-1 flex-col overflow-hidden">
                    <header className="no-print z-10 flex h-14 shrink-0 items-center gap-3 border-b border-slate-200 bg-white/95 px-3 shadow-sm sm:px-4 lg:hidden">
                        <Sheet
                            open={mobileMenuPathname !== null && mobileMenuPathname === pathname}
                            onOpenChange={(open) => setMobileMenuPathname(open ? pathname : null)}
                        >
                            <SheetTrigger
                                aria-label="Menu"
                                className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-primary"
                            >
                                <Menu className="h-5 w-5" />
                            </SheetTrigger>
                            <SheetContent
                                side="left"
                                showCloseButton={false}
                                className="gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground data-[side=left]:w-[min(20rem,88vw)] [@media(max-height:480px)]:overflow-y-auto"
                            >
                                <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/10 pl-5 pr-3">
                                    <Link
                                        href={logoHref}
                                        onClick={() => setMobileMenuPathname(null)}
                                        className="flex min-w-0 items-center gap-3 font-bold text-sidebar-foreground"
                                    >
                                        <div className="shrink-0 rounded-lg bg-white/10 p-2 text-firplak-ivory ring-1 ring-white/15">
                                            <Package className="h-5 w-5" />
                                        </div>
                                        <SheetTitle className="truncate text-lg font-bold text-sidebar-foreground">SamiGen</SheetTitle>
                                    </Link>
                                    <SheetClose
                                        aria-label="Cerrar menu"
                                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                                    >
                                        <X className="h-5 w-5" />
                                    </SheetClose>
                                </div>
                                <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 text-sm font-medium [@media(max-height:480px)]:flex-none [@media(max-height:480px)]:overflow-visible">
                                    <div className="grid gap-1">
                                        <SidebarNavigation
                                            permissions={access.permissions}
                                            isAdmin={access.isAdmin}
                                            pathname={pathname}
                                            generateHref={generateHref}
                                            isCollapsed={false}
                                            mobile
                                            onNavigate={() => setMobileMenuPathname(null)}
                                        />
                                    </div>
                                </nav>
                                <SidebarFooter {...footerProps} isCollapsed={false} />
                            </SheetContent>
                        </Sheet>
                        <Link href={logoHref} className="flex min-w-0 items-center gap-2 font-bold tracking-tight text-primary">
                            <Package className="h-5 w-5 shrink-0" />
                            <span className="truncate text-base">SamiGen</span>
                        </Link>
                    </header>

                    <main className={cn(
                        'min-h-0 flex-1 overflow-auto bg-background p-3 sm:p-4 md:p-6 xl:p-8',
                        isBuilderRoute && 'flex flex-col md:p-4 xl:overflow-hidden xl:p-4'
                    )}>
                        <div className={cn(
                            'mx-auto w-full max-w-7xl',
                            isBuilderRoute && 'flex max-w-none flex-1 flex-col xl:h-full xl:min-h-0'
                        )}>
                            {children}
                        </div>
                    </main>
                </div>
            </div>
            <Toaster />
        </>
    )
}
