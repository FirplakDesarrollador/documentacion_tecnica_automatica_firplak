'use server'

import { dbQuery } from '@/lib/supabase'
import { markNamingStaleForGlossaryTerms, processNamingJobsInline } from '@/lib/engine/namingQueue'
import { resetGlossaryCache } from '@/lib/engine/translator'
import { revalidatePath, revalidateTag } from 'next/cache'
import { assertPermission } from '@/utils/auth/access'
import { after } from 'next/server'

async function assertAdminAccess() {
    await assertPermission('module:configuration:glossary')
}

export async function getGlossaryAction() {
    await assertAdminAccess()

    return await dbQuery(`SELECT * FROM public.glossary ORDER BY term_es ASC`) || []
}

export async function upsertGlossaryTermAction(data: { id?: string, term_es: string, term_en: string, category?: string }) {
    await assertAdminAccess()

    const { id, term_es, term_en, category } = data
    const termEsEsc = term_es.toUpperCase().replace(/'/g, "''")
    const termEnEsc = term_en.toUpperCase().replace(/'/g, "''")
    const categoryEsc = category ? `'${category.replace(/'/g, "''")}'` : 'NULL'
    const existingRows = id
        ? await dbQuery(`SELECT term_es, category FROM public.glossary WHERE id = $1 LIMIT 1`, [id]) || []
        : []
    const previousTermEs = existingRows[0]?.term_es ? String(existingRows[0].term_es) : null

    if (id) {
        await dbQuery(`
            UPDATE public.glossary 
            SET term_es = '${termEsEsc}', term_en = '${termEnEsc}', category = ${categoryEsc}
            WHERE id = '${id}'
        `)
    } else {
        await dbQuery(`
            INSERT INTO public.glossary (term_es, term_en, active, priority, category)
            VALUES ('${termEsEsc}', '${termEnEsc}', true, ${category === 'RESOLVED_TYPE' ? 20 : 10}, ${categoryEsc})
        `)
    }
    resetGlossaryCache()
    await markNamingStaleForGlossaryTerms([
        { termEs: term_es, previousTermEs, category },
    ], 'glossary_update')
    await processNamingJobsInline()
    revalidatePath('/configuration/glossary')
    revalidatePath('/pending')
    revalidatePath('/')
    revalidateTag('validation-sweep', { expire: 0 })
}

export async function resolveZoneHomeEnAction(zoneEs: string | null | undefined): Promise<string | null> {
    await assertAdminAccess()

    if (!zoneEs) return null

    const key = zoneEs.trim().toUpperCase()
    try {
        const rows = await dbQuery(
            `SELECT term_en FROM public.glossary 
             WHERE term_es = '${key.replace(/'/g, "''")}' 
               AND active = true 
             LIMIT 1`
        )
        return rows && rows.length > 0 ? (rows[0].term_en as string) : null
    } catch {
        return null
    }
}

export async function saveGlossaryTermsAction(terms: { term_es: string, term_en: string, category: string, priority: number }[]) {
    await assertAdminAccess()

    if (!terms || terms.length === 0) return { success: true }

    try {
        const normalizeGlossaryInput = (t: { term_es: string, term_en: string, category: string, priority: number }) => {
            const rawEs = String(t.term_es || '').trim().toUpperCase()
            const rawEn = String(t.term_en || '').trim().toUpperCase()
            let category = String(t.category || 'TECHNICAL_TERM').trim().toUpperCase()
            let termEs = rawEs

            const resolvedTypePrefix = 'RESOLVED_TYPE_MISSING:'
            if (termEs.startsWith(resolvedTypePrefix)) {
                termEs = termEs.slice(resolvedTypePrefix.length).trim()
                category = 'RESOLVED_TYPE'
            }

            return { termEs, termEn: rawEn, category, priority: t.priority }
        }

        const normalized = terms.map(normalizeGlossaryInput)
        if (normalized.some(term => !term.termEs || !term.termEn || !Number.isInteger(term.priority))) {
            return { success: false, message: 'Completa el término en español, la traducción y la prioridad.' }
        }
        const uniqueTerms = [...new Map(normalized.map(term => [term.termEs, term])).values()]
        const readTerms = async (): Promise<Record<string, unknown>[]> => {
            const rows = await dbQuery(`
                SELECT term_es, term_en, category, priority, active
                FROM public.glossary
                WHERE term_es IN (SELECT jsonb_array_elements_text($1::jsonb))
            `, [JSON.stringify(uniqueTerms.map(term => term.termEs))])
            if (!Array.isArray(rows)) throw new Error('No se pudieron verificar los términos del glosario.')
            return rows
        }
        const matches = (rows: Record<string, unknown>[], term: typeof uniqueTerms[number]) => rows.some(row =>
            row.term_es === term.termEs && row.term_en === term.termEn && row.category === term.category &&
            row.priority === term.priority && row.active === true)
        const existing = await readTerms()
        const changed = uniqueTerms.filter(term => !matches(existing, term))
        if (!changed.length) {
            resetGlossaryCache()
            return { success: true, message: 'La traducción ya estaba registrada.', terms: existing }
        }

        await dbQuery(`
            INSERT INTO public.glossary (term_es, term_en, category, priority, active)
            SELECT "termEs", "termEn", category, priority, true
            FROM jsonb_to_recordset($1::jsonb) AS input("termEs" text, "termEn" text, category text, priority integer)
            ON CONFLICT (term_es) DO UPDATE
            SET term_en = EXCLUDED.term_en, category = EXCLUDED.category,
                priority = EXCLUDED.priority, active = true
            WHERE (glossary.term_en, glossary.category, glossary.priority, glossary.active)
                IS DISTINCT FROM (EXCLUDED.term_en, EXCLUDED.category, EXCLUDED.priority, true)
        `, [JSON.stringify(changed)])

        resetGlossaryCache()
        revalidatePath('/configuration/glossary')
        revalidatePath('/pending')
        revalidatePath('/')
        revalidateTag('validation-sweep', { expire: 0 })

        after(async () => {
            try {
                await markNamingStaleForGlossaryTerms(changed, 'glossary_update')
                await processNamingJobsInline()
            } catch (error) {
                console.error('Falló el recálculo del catálogo después de guardar el glosario:', error)
            }
        })

        const saved = await readTerms().catch(() => null)
        if (!saved || !uniqueTerms.every(term => matches(saved, term))) {
            return { success: false, message: 'El guardado está pendiente de verificar. Revisa el término en el glosario.' }
        }

        return { success: true, message: `Se guardaron ${uniqueTerms.length} términos correctamente.`, terms: saved }
    } catch (error) {
        console.error('Error saving glossary terms:', error)
        return { success: false, message: `Error al guardar términos: ${(error as Error).message}` }
    }
}

export async function deleteGlossaryTermAction(id: string) {
    await assertAdminAccess()

    const existingRows = await dbQuery(`SELECT term_es, category FROM public.glossary WHERE id = $1 LIMIT 1`, [id]) || []
    const deletedTermEs = existingRows[0]?.term_es ? String(existingRows[0].term_es) : ''
    const deletedCategory = existingRows[0]?.category ? String(existingRows[0].category) : null
    await dbQuery(`DELETE FROM public.glossary WHERE id = '${id}'`)
    resetGlossaryCache()
    await markNamingStaleForGlossaryTerms([
        { termEs: deletedTermEs, category: deletedCategory },
    ], 'glossary_delete')
    await processNamingJobsInline()
    revalidatePath('/configuration/glossary')
    revalidatePath('/pending')
    revalidatePath('/')
    revalidateTag('validation-sweep', { expire: 0 })
}
