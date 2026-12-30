-- Códigos SAP de compra (C + familia, p. ej. CQUA01-0104-000-0000): la familia del catálogo
-- se guarda sin la letra, igual que en los códigos de venta (V).
-- Misma regla que src/lib/engine/itemFamilyCode.ts. Reversión: dejar solo regexp_replace(p1, '^V', '', 'i').
CREATE OR REPLACE FUNCTION public.parse_sku_complete(p_sku_complete text)
 RETURNS TABLE(family_code text, reference_code text, version_code text, color_code text, sku_base text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  parts text[];
  p1 text;
BEGIN
  IF p_sku_complete IS NULL OR btrim(p_sku_complete) = '' THEN
    RAISE EXCEPTION 'SKU_COMPLETE is required';
  END IF;

  parts := regexp_split_to_array(btrim(p_sku_complete), '-');
  IF array_length(parts, 1) IS NULL OR array_length(parts, 1) < 4 THEN
    RAISE EXCEPTION 'Invalid SKU_COMPLETE format: %', p_sku_complete;
  END IF;

  p1 := parts[1];
  sku_base := parts[1] || '-' || parts[2] || '-' || parts[3];
  family_code := regexp_replace(p1, '^(V|C(?=[A-Z]{3}[0-9]{2}$))', '', 'i');
  reference_code := parts[2];
  version_code := parts[3];
  color_code := parts[4];
  RETURN NEXT;
END;
$function$;
