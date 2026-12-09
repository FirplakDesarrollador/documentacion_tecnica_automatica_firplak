# Tipografías de plantillas

Al incorporar una tipografía o modificar cómo se guardan las fuentes de las plantillas, revisar el flujo completo antes de declarar la función lista.

1. Comprobar en Supabase I+D (`nbifmxggfusipomspoly`) las columnas y restricciones `CHECK` vigentes de `public.plantillas_doc_tec`. El catálogo `src/lib/templates/templateTypography.ts`, los valores aceptados por la base y las fuentes cargadas en `src/app/fonts.tsx` deben coincidir.
2. Si el código necesita columnas o valores nuevos, preparar una migración mínima y aplicarla al proyecto de destino autorizado antes de usar el formulario. Verificar las columnas y ambos `CHECK` tras la migración. La ausencia de una columna causa `42703`; una fuente excluida del `CHECK` causa `23514`.
3. Verificar que la fuente se cargue en el editor y en la ruta de render de exportación e impresión. Confirmar pesos y estilos necesarios y comprobar que el build incluya los archivos requeridos en Vercel.
4. Probar el guardado y la relectura de una plantilla con la fuente elegida, incluida la fuente secundaria cuando corresponda. Comprobar vista previa y exportación con el mismo resultado. Conservar la compatibilidad con plantillas guardadas antes del cambio.
5. Si se usa un archivo de fuente suministrado, conservar sus condiciones de licencia y verificar que cubran la forma de distribución y uso elegida.
