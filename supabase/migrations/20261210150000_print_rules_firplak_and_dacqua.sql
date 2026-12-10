-- Reglas "aplica a" acordadas para que cada SKU tenga una sola etiqueta productiva.
-- Son datos de configuración, no lógica: equivalen a configurarlas en /templates > Impresión en producción,
-- y desde ahí se mantienen. El código solo cruza estas reglas con los datos del producto.

COMMENT ON COLUMN public.plantillas_doc_tec.print_applicability IS
  'Reglas "aplica a" para Core: {family_codes, product_types, use_destinations, manufacturing_processes, label_panel_counts, reference_codes}. Vacío = todo el alcance de marca.';

-- Firplak: muebles y tapas vessel dejan de competir. LAVAMANOS, LAVARROPAS y MUESTRA quedan sin etiqueta hasta tener plantilla.
UPDATE public.plantillas_doc_tec
SET print_applicability = '{"product_types": ["MUEBLE"]}'::jsonb, updated_at = now()
WHERE id = '73f289e2-48e1-4240-8d92-0acbdcc05f79';

UPDATE public.plantillas_doc_tec
SET print_applicability = '{"product_types": ["TAPA VESSEL"]}'::jsonb, updated_at = now()
WHERE id = '52d743a1-3945-4b46-a149-3fab1368fd3b';

-- D-ACQUA: la etiqueta depende del proceso de planta (mármol sintético vs muebles nacional/exterior).
UPDATE public.plantillas_doc_tec
SET print_applicability = '{"manufacturing_processes": ["MÁRMOL SINTÉTICO"]}'::jsonb, updated_at = now()
WHERE id = '3b44bb50-299d-404c-b2ff-c478f8d08f8c';

UPDATE public.plantillas_doc_tec
SET print_applicability = '{"manufacturing_processes": ["MUEBLES NACIONAL", "MUEBLES EXTERIOR"]}'::jsonb, updated_at = now()
WHERE id = '9ea1084b-12ee-4ca7-8f48-e944e01d624e';

-- Cod+Desc nació por contingencia (etiqueta de proveedor con el SKU del kit): queda como opción secundaria para muebles.
UPDATE public.plantillas_doc_tec
SET print_applicability = '{"product_types": ["MUEBLE"]}'::jsonb, is_print_default = false, updated_at = now()
WHERE id = 'efacaf7b-d313-4c0c-9145-01b166232f17';

-- Plantilla de prueba.
UPDATE public.plantillas_doc_tec
SET production_enabled = false, updated_at = now()
WHERE id = 'badbfcf7-c9dd-4072-8cc3-c6d023732c14';
