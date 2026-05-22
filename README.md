# POS Tienda — Sistema de inventario y punto de venta

Monorepo con **API NestJS + Prisma** (SQLite local o **PostgreSQL** en Docker/producción) y **frontend React (Vite) + TypeScript + Tailwind**.

## Arquitectura

```
comenzar/
├── backend/          # API REST NestJS (Swagger en /docs)
├── frontend/         # SPA React para caja y administración
├── docker-compose.yml
└── README.md
```

### Diseño pensado para crecer a múltiples sucursales

- Todas las entidades operativas (`Product`, `Category`, ventas, movimientos) llevan **`branchId`**.
- Roles y usuarios pueden asociarse a una sucursal (`User.branchId`); los administradores suelen tener acceso multi-sucursal vía rutas que filtran por `branch`.
- Para añadir otra tienda solo se crea un `Branch` y se asignan productos/usuarios; la lógica de negocio ya está acotada por sucursal.

### Funcionalidades

| Área | Descripción |
|------|-------------|
| Inventario | Productos con SKU/código de barras, categorías, stock mínimo, movimientos, alertas |
| POS | Carrito, búsqueda, pagos (efectivo/tarjeta/transferencia/mixto), cambio y ganancia por venta |
| Promociones | Motor JSON con tipos BXGY, combo fijo, % en selección, N×M y ventanas fecha/hora/día; opciones **maxCombinationsPerSale** y **suppressIfPromotionIds** en `ruleJson`; en caja se puede enviar **`excludedPromotionIds`** para no aplicar promos mal configuradas |
| Finanzas | Resúmenes diarios/mensuales, CSV (Excel-compatible); **ticket** imprimible desde caja y desde historial (ventana emergente del navegador) |
| Usuarios | JWT, roles ADMIN / CAJERO; alta (**POST**) y **edición/desactivación** (**PATCH**) en panel admin |
| Extra | Auditoría, cierre de caja (turno), modo oscuro y atajos en el cliente |

---

## Requisitos

- Node.js 20+
- Docker (solo si usas Postgres con compose)

---

## Instalación rápida (desarrollo local, SQLite)

Seguir en este orden en **dos terminales** (backend y frontend).

1. **Clonar** el repositorio y entrar a la carpeta del proyecto.
2. **Backend — variables de entorno**  
   `cp backend/env.example backend/.env` (o créalo a mano). Ajusta si hace falta `JWT_SECRET`; `DATABASE_URL` por defecto usa `file:./dev.db`. Opcional: `APP_TIMEZONE=America/Bogota` (calendario reportes y promos).
3. **Backend — dependencias**  
   `cd backend` → `npm install`
4. **Backend — Prisma**  
   `npx prisma generate` → `npx prisma migrate deploy` (aplica migraciones sobre `dev.db` vacío o existente).
5. **Backend — datos de demostración (opcional)**  
   `npm run db:seed` (crea sede demo, usuarios y productos; **solo desarrollo**).  
   Si la base ya tiene datos que quieres borrar del todo y volver a migraciones + seed: `npm run db:reset` (**borra** ventas, movimientos, productos seed, etc.).
6. **Arrancar la API**  
   `npm run start:dev` → API en **http://localhost:4000**, Swagger **http://localhost:4000/docs**.
7. **Frontend — configuración**  
   Nueva terminal en la raíz del repo: `cd frontend`, `cp env.example .env`. Comprueba `VITE_API_URL=http://localhost:4000`.
8. **Frontend — dependencias y app**  
   `npm install` → `npm run dev` → abre **http://localhost:5173**.
9. **Iniciar sesión**  
   Tras seed: `admin@tienda.demo` / `Admin123!` y `cajero@tienda.demo` / `Cajero123!` (o las que definiste con `SEED_ADMIN_PASSWORD` / `SEED_CASHIER_PASSWORD` en `.env` antes del seed).

Si `npx prisma generate` falla con **EPERM** en Windows, cierra el proceso del backend que esté usando `query_engine` y vuelve a ejecutar el comando.

---

## Base de datos

### Opción rápida (SQLite, sin Docker)

El repo está preparado para desarrollo **local con SQLite**: en `backend/.env` suele tenerse `DATABASE_URL="file:./dev.db"` y en `backend/prisma/schema.prisma` el `provider = "sqlite"`. Migraciones + seed igual que más abajo; no hace falta levantar Postgres.

**Zona horaria de tienda (`APP_TIMEZONE` en `.env`):** valor IANA como `America/Bogota`. Los reportes por **día** y **mes** y las promoción `SCHEDULE_WINDOWS` usan ese calendario y reloj (no dependen de la zona del servidor). Los `createdAt` en base son instantes en UTC; si exportas CSV de ventas, la columna de fecha/hora aparece ya en la zona de la tienda con offset.

**Vaciar datos operativos (ventas, movimientos inventario, caja de turnos, auditoría, productos del seed…) y volver al estado inicial con migraciones + seed:**

```bash
cd backend
npm run db:reset
```

Equivale a `prisma migrate reset --force`.

Para **producción** o equipos que prefieren Postgres + Docker:

### Postgres con Docker Compose

```bash
docker compose up -d
```

Copia variables:

```bash
cp backend/env.example backend/.env
```

Ajusta `DATABASE_URL` en `backend/.env` si tus credenciales difieren:

```
DATABASE_URL="postgresql://pos:pos_secret@localhost:5432/pos_db?schema=public"
JWT_SECRET="cambia-esto-en-produccion-min-32-caracteres"
JWT_EXPIRES_IN="8h"
PORT=4000
APP_TIMEZONE="America/Bogota"
CORS_ORIGIN="http://localhost:5173"
```

Migraciones y datos de ejemplo:

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run db:seed
npm run start:dev
```

Swagger: http://localhost:4000/docs

Opcional — estática — en backend: `npm run lint` (autocorrecciones con `npm run lint:fix`).

---

## Frontend

```bash
cd frontend
cp env.example .env
npm install
npm run dev
```

App: http://localhost:5173

**Moneda (Colombia):** montos en **COP** con formato **`es-CO`** (miles con punto `.`, decimales con coma `,`). Caja y formularios aceptan el mismo convenio.

- **ADMIN:** panel `/`; **Promociones** `/admin/promotions`; **Inventario** `/admin/inventory`; historial **`/admin/sales`** (botón **Ticket** usa `GET /sales/:id`); reportes **`/admin/reports`**; auditoría **`/admin/audit`**; usuarios **`/admin/users`** (listado, alta y edición incl. desactivación).  
- **Caja POS** `/pos`: búsqueda, carrito, turno opcional (**`/cash-shifts/*`**), preview de promos y cobro (medio único o **pago mixto**, descuento manual, ayuda para vuelto en efectivo) con `POST /sales`. Tras el cobro, **Imprimir ticket** imprime desde la última venta cerrada sin volver a consultar la API.

**Impresión:** el ticket se abre en una ventana nueva y se invoca **Imprimir** (diálogo del sistema). Puede hacer falta permitir ventanas emergentes para el dominio si el navegador las bloquea.

### Google Chrome

1. Levantá **API** (`npm run start:dev` en `backend`, puerto **4000**) y **Vite** (`npm run dev` en `frontend`, puerto **5173**).
2. Abrí **http://localhost:5173** (o desde VS Code/Cursor: depurador **Chrome: POS (Vite)**).
3. Si entrás por **127.0.0.1:5173**, funciona igual: el servidor admite ese origen cuando no configurás solo un `localhost` distinto en `CORS_ORIGIN`.
4. En **Chrome → Configuración → Privacidad → Ventanas emergentes**, permití popups para `localhost` si necesitás **Imprimir ticket**.
5. Si ves error de red / CORS, revisá que `frontend/.env` tenga `VITE_API_URL=http://localhost:4000` y que no mezcles en la misma pestaña **`localhost`** y **`127.0.0.1`** con un `CORS_ORIGIN` en `.env` del backend que solo liste uno de los dos (en ese caso, unificá la URL que usás o añadí ambos separados por coma).

Usuario seed **admin**: `admin@tienda.demo` / `Admin123!`  
Usuario seed **cajero**: `cajero@tienda.demo` / `Cajero123!`

---

## Producción

1. Fuerte `JWT_SECRET`, HTTPS, `CORS_ORIGIN` restrictivo.
2. `npm run build` en `backend` y `frontend`; sirve estáticos con nginx o mismo host detrás del API.
3. Backups Postgres: `pg_dump` programado (el README no sustituye tu política de backup operativa).

### PWA / offline / Electron

- El proyecto web está listo para añadir **Vite PWA** o envolver en **Electron** sin cambiar la API.
- Offline real requiere cola local y sincronización; puede añadirse como fase siguiente.

---

## API resumida

| Método | Ruta | Rol |
|--------|------|-----|
| POST | `/auth/login` | — |
| GET | `/branches` | ADMIN, CAJERO |
| GET | `/dashboard/summary` | ADMIN |
| CRUD | `/categories`, `/products` | ADMIN inventario |
| POST | `/inventory/movements` | ADMIN |
| GET | `/inventory/movements` | ADMIN |
| GET | `/inventory/investment` | ADMIN (valor stock × costo por producto) |
| GET | `/inventory/low-stock` | ADMIN |
| CRUD | `/promotions`, POST `/promotions/preview` | ADMIN / preview ADMIN |
| POST | `/sales` | ADMIN, CAJERO |
| GET | `/sales/:id` | ADMIN (detalle para ticket/consulta) |
| GET | `/sales/report/daily`, `/sales/report/monthly` | ADMIN |
| GET | `/sales/export/month.csv?ym=YYYY-MM` | ADMIN |
| GET | `/cash-shifts/active`, POST open/close | CAJERO+ |
| GET | `/audit` | ADMIN |
| GET, POST | `/users` | ADMIN |
| PATCH | `/users/:id` | ADMIN (nombre, rol, sede, activo, contraseña nueva opcional; no poder desactivarse a sí mismo) |

Documentación OpenAPI completa en **Swagger**.

---

## Lector de código de barras

En caja el campo de búsqueda acepta escaneo HID (el lector envía texto + Enter): enfoque en el buscador y escanear; opcionalmente atajo `/` enfoca el buscador.

---

## Licencia

Uso interno / demo educativa — ajusta según tu organización.
