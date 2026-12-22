# Vinyl Coop

Asistente mobile-first y determinista para elegir y practicar mezclas con una colección de vinilos físicos. Elegís el track que suena en el deck A y la app rankea qué disco poner después según BPM/pitch, clave Camelot, energía y afinidad de género. Cada transición practicada se guarda con rating y notas, agrupada por sesión.

## Arquitectura

| Capa | Qué es |
| --- | --- |
| Frontend | React 19 + Vite, PWA. El motor de recomendaciones corre en el cliente (`src/lib`). |
| API | Funciones serverless en `api/` (Vercel). En local las sirve un middleware de Vite. |
| Datos | Supabase: tablas `tracks`, `practice_logs`, `login_attempts` y bucket público `covers`. |
| Importación | Google Sheets, opcional, solo como fuente de importación (`/api/sync-sheets`). |
| Acceso | Una contraseña compartida (`APP_PASSWORD`) y cookie firmada con vencimiento a 30 días. |

El navegador nunca habla con Supabase: todo pasa por `api/`, que usa la clave `service_role`. Las tablas tienen RLS activo sin políticas, así que la clave pública (anon) no puede leer ni escribir nada.

## Puesta en marcha

Requisitos: Node.js 22+.

```bash
npm install
cp .env.example .env
npm run dev
```

La app queda en `http://localhost:5173`. Sin variables de Supabase arranca en **modo demo** con una colección de prueba y sin guardar nada.

## Variables de entorno

| Variable | Obligatoria | Uso |
| --- | --- | --- |
| `APP_PASSWORD` | En producción | Contraseña de acceso. En local, si falta, es `vinylcoop`. |
| `SESSION_SECRET` | En producción | Firma de la cookie de sesión. Generar con `openssl rand -hex 32`. |
| `SUPABASE_URL` | Para persistir | URL del proyecto. |
| `SUPABASE_SERVICE_ROLE_KEY` | Para persistir | Clave de backend. Nunca exponerla ni usar prefijo `VITE_`. |
| `GOOGLE_SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY` | No | Solo para importar desde Sheets. |

En producción, si falta `APP_PASSWORD` o `SESSION_SECRET`, el login responde 500 en lugar de caer en un valor por defecto.

## Base de datos

El esquema vive en `supabase/migrations/` y todo cambio se hace con una migración nueva:

```bash
npx supabase link --project-ref <project-ref>
npx supabase db push
```

`20261222205417_lock_down_public_access.sql` quita el acceso público a las tablas. Ya está aplicada en producción. En un proyecto nuevo, el backend tiene que tener `SUPABASE_SERVICE_ROLE_KEY` antes de aplicarla; si no, se rompen todas las lecturas y escrituras.

## Importar desde Google Sheets

El botón "Sincronizar desde Sheets" del catálogo lee la pestaña `Vinyl Inventory`. Supabase es la fuente de verdad, así que la importación:

- agrega los tracks que todavía no existen;
- completa campos que están vacíos en la base;
- nunca sobrescribe un valor ya guardado (ediciones y carátulas hechas en la app se conservan).

Para configurarlo hay que crear una Service Account en Google Cloud con la Google Sheets API habilitada, compartirle la planilla y copiar su `client_email` y `private_key` a las variables de entorno. No guardes el JSON de la clave dentro del repo.

## Carátulas

Se suben por `/api/upload-cover`: JPG, PNG o WebP de hasta 3 MB, con el tipo verificado por contenido. Al borrar un track o cambiarle la carátula, el archivo anterior se elimina del bucket si ningún otro track lo usa.

## Pruebas

```bash
npm test                  # unitarias, no tocan servicios externos
npm run test:integration  # contra Supabase y Sheets reales (usa .env)
npm run build             # chequeo de tipos + bundle de producción
```

GitHub Actions corre `npm test` y `npm run build` en cada push a `main` y en cada pull request.

## Despliegue en Vercel

Conectar el repo (framework Vite, detectado solo) y cargar las variables de entorno de la tabla de arriba en el proyecto. Las funciones de `api/` se despliegan como Vercel Functions.

## Scripts

- `scripts/generate-icons.py`: regenera `public/icon-192.png` y `public/icon-512.png` (solo stdlib de Python). Ejecutar desde la raíz del repo.
