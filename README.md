# POS Tienda — Sistema de inventario y punto de venta

Monorepo con **API NestJS + Prisma** (SQLite en desarrollo o **PostgreSQL** en Docker/producción) y **frontend React (Vite) + TypeScript + Tailwind**.

Pensado para tiendas con una o varias sucursales, roles de administrador y cajero, y operación diaria en pesos colombianos (COP).

---

## Funcionalidades del proyecto

### Inventario y catálogo
- Productos con **SKU**, **código de barras**, nombre, precio de venta, costo, stock, unidad, marca y categoría.
- **Imágenes de producto**: subida desde el panel de inventario (JPG, PNG, WebP, GIF) y visualización en caja.
- Categorías por sucursal.
- Movimientos de inventario: entradas por compra/ajuste, salidas por ajuste/merma.
- Alertas de **stock bajo** e informe de **inversión** (valor del stock × costo).

### Punto de venta (caja)
- Búsqueda por **nombre**, **SKU** o **código de barras** (compatible con lectores HID que envían texto + Enter).
- Carrito con imagen, SKU, código de barras, nombre y precio por línea.
- Cobro con **efectivo**, **tarjeta**, **transferencia** o **pago mixto**.
- Descuento manual y vista previa de **promociones** antes de cobrar.
- Exclusión puntual de promociones en una venta.
- Ayuda para calcular **vuelto** en efectivo.
- **Impresión de ticket** desde la caja (ventana emergente del navegador).
- **Turno de caja**: apertura con fondo inicial y cierre con nota.

### Promociones
- Motor configurable con reglas JSON: 2×1 / N×M, combo precio fijo, % en categoría o productos, ventanas por día/hora.
- Vista previa del descuento en caja antes de registrar la venta.

### Administración y finanzas
- Panel de resumen (dashboard) para administradores.
- Historial de ventas con reimpresión de ticket.
- Reportes **diarios** y **mensuales**; exportación **CSV** compatible con Excel.
- Gestión de **usuarios** (alta, edición, desactivación) con roles **ADMIN** y **CAJERO**.
- **Auditoría** de acciones relevantes.
- Soporte **multi-sucursal**: productos, ventas e inventario acotados por sede (`branchId`).

### Seguridad y API
- Autenticación **JWT** con expiración configurable.
- Documentación **Swagger** en `/docs`.
- Zona horaria de tienda (`APP_TIMEZONE`, p. ej. `America/Bogota`) para reportes y promos programadas.

---

## Requisitos

- **Node.js 20+** y npm
- **Docker** (opcional, solo si usas PostgreSQL con `docker-compose`)

---

## Instalación

### 1. Clonar el repositorio

```bash
git clone https://github.com/nkmkfreedom-cmyk/tienda2.git
cd tienda2
```

### 2. Backend

```bash
cd backend
cp env.example .env
npm install
npx prisma generate
npx prisma migrate deploy
npm run db:seed
```

El archivo `backend/.env` incluye por defecto SQLite (`DATABASE_URL="file:./dev.db"`). Ajusta `JWT_SECRET` antes de producción.

Variables útiles:

| Variable | Descripción |
|----------|-------------|
| `DATABASE_URL` | SQLite (`file:./dev.db`) o URL PostgreSQL |
| `JWT_SECRET` | Secreto para tokens (mín. 32 caracteres en producción) |
| `PORT` | Puerto de la API (default `4000`) |
| `APP_TIMEZONE` | Zona IANA de la tienda (default `America/Bogota`) |
| `CORS_ORIGIN` | Orígenes del frontend separados por coma |

### 3. Frontend

En otra terminal, desde la raíz del repo:

```bash
cd frontend
cp env.example .env
npm install
```

Comprueba que `frontend/.env` tenga:

```
VITE_API_URL=http://localhost:4000
```

---

## Inicialización y arranque

Necesitas **dos terminales** (backend y frontend).

**Terminal 1 — API:**

```bash
cd backend
npm run start:dev
```

- API: http://localhost:4000  
- Swagger: http://localhost:4000/docs  

**Terminal 2 — aplicación web:**

```bash
cd frontend
npm run dev
```

- App: http://localhost:5173  

### Iniciar sesión (datos de demo)

Tras `npm run db:seed`:

| Rol | Email | Contraseña |
|-----|-------|------------|
| Admin | `admin@tienda.demo` | `Admin123!` |
| Cajero | `cajero@tienda.demo` | `Cajero123!` |

Puedes cambiar las contraseñas del seed con `SEED_ADMIN_PASSWORD` y `SEED_CASHIER_PASSWORD` en `backend/.env` **antes** de ejecutar el seed.

### Rutas principales

| Rol | Ruta | Uso |
|-----|------|-----|
| Admin | `/` | Panel resumen |
| Admin | `/admin/inventory` | Productos, categorías, movimientos, imágenes |
| Admin | `/admin/promotions` | Promociones |
| Admin | `/admin/sales` | Historial de ventas |
| Admin | `/admin/reports` | Reportes y CSV |
| Admin | `/admin/users` | Usuarios |
| Admin | `/admin/audit` | Auditoría |
| Cajero / Admin | `/pos` | Punto de venta |

---

## Arquitectura

```
tienda2/
├── backend/          # API REST NestJS (Swagger en /docs)
├── frontend/         # SPA React para caja y administración
├── docker-compose.yml
└── README.md
```

---

## Base de datos

### SQLite (desarrollo local, recomendado para empezar)

No requiere Docker. Con `DATABASE_URL="file:./dev.db"` en `backend/.env`, las migraciones y el seed funcionan tal como se describe arriba.

**Resetear todo** (borra ventas, movimientos, productos demo, etc. y vuelve a migrar + seed):

```bash
cd backend
npm run db:reset
```

### PostgreSQL con Docker

```bash
docker compose up -d
```

Ajusta `DATABASE_URL` en `backend/.env`:

```
DATABASE_URL="postgresql://pos:pos_secret@localhost:5432/pos_db?schema=public"
```

Luego:

```bash
cd backend
npm install
npx prisma generate
npx prisma migrate deploy
npm run db:seed
npm run start:dev
```

---

## Lector de código de barras

1. Enfoca el buscador de caja (`/pos`).
2. Escanea el código; el lector HID escribe el número y pulsa Enter.
3. Atajo de teclado **`/`** enfoca el buscador cuando no hay foco en un campo de texto.

Productos demo con código de barras: Arroz `750100010001`, Cola `750100050050`.

---

## API resumida

| Método | Ruta | Rol |
|--------|------|-----|
| POST | `/auth/login` | — |
| GET | `/branches` | ADMIN, CAJERO |
| GET | `/dashboard/summary` | ADMIN |
| CRUD | `/categories`, `/products` | ADMIN |
| POST / DELETE | `/products/:id/image` | ADMIN (subir / quitar imagen) |
| POST | `/inventory/movements` | ADMIN |
| GET | `/inventory/movements`, `/inventory/low-stock`, `/inventory/investment` | ADMIN |
| CRUD | `/promotions`, POST `/promotions/preview` | ADMIN / preview |
| POST | `/sales` | ADMIN, CAJERO |
| GET | `/sales/:id` | ADMIN |
| GET | `/sales/report/daily`, `/sales/report/monthly` | ADMIN |
| GET | `/sales/export/month.csv?ym=YYYY-MM` | ADMIN |
| GET / POST | `/cash-shifts/active`, open, close | CAJERO+ |
| GET | `/audit` | ADMIN |
| GET, POST, PATCH | `/users` | ADMIN |

Documentación completa en **Swagger**: http://localhost:4000/docs

---

## Producción

1. Usa un `JWT_SECRET` fuerte, HTTPS y `CORS_ORIGIN` restrictivo.
2. Ejecuta `npm run build` en `backend` y `frontend`; sirve el frontend con nginx o detrás del mismo host que la API.
3. Programa backups de PostgreSQL (`pg_dump`) si usas Postgres.
4. Las imágenes de productos se guardan en `backend/uploads/`; inclúyelas en tu estrategia de backup.

---

## Solución de problemas

- **`npx prisma generate` falla con EPERM en Windows:** cierra el backend que esté en ejecución y vuelve a ejecutar el comando.
- **Error de red / CORS:** verifica `VITE_API_URL` y que uses la misma URL (`localhost` o `127.0.0.1`) en navegador y en `CORS_ORIGIN`.
- **Ticket no imprime:** permite ventanas emergentes para `localhost` en el navegador.

---

## Licencia

Uso interno / demo educativa — ajusta según tu organización.
