const LS_BRANCH = 'pos-active-branch-id'

/** Base URL sin slash final */
export function getApiUrl(): string {
  const raw = import.meta.env.VITE_API_URL as string | undefined
  return (raw?.replace(/\/$/, '').trim() || 'http://localhost:4000') as string
}

export function buildUrl(path: string): string {
  const base = getApiUrl()
  const p = path.startsWith('/') ? path : `/${path}`
  return `${base}${p}`
}

export function getStoredBranchId(): string | null {
  try {
    return localStorage.getItem(LS_BRANCH)
  } catch {
    return null
  }
}

export function setStoredBranchId(id: string | null): void {
  try {
    if (!id) localStorage.removeItem(LS_BRANCH)
    else localStorage.setItem(LS_BRANCH, id)
  } catch {
    /* ignore quota */
  }
}

export type LoginBody = {
  email: string
  password: string
  branchId?: string
}

export type LoginResponse = {
  access_token: string
  user: {
    id: string
    email: string
    role: string
    fullName?: string | null
    branchId: string | null
    branchName?: string | null
  }
}

async function readBody(res: Response): Promise<unknown> {
  const text = await res.text()
  if (!text) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

function unwrapMessage(body: unknown): string {
  if (body && typeof body === 'object' && 'message' in body) {
    const m = (body as { message?: unknown }).message
    if (typeof m === 'string') return m
    if (Array.isArray(m)) return m.filter((x) => typeof x === 'string').join(' ')
  }
  if (typeof body === 'string') return body
  return 'Error desconocido'
}

/** Petición REST con Bearer + sucursal (header cuando exista branchId efectivo). */
export async function apiFetch(
  path: string,
  init: RequestInit = {},
  branchIdEffective: string | null,
  token?: string | null,
): Promise<Response> {
  const headers = new Headers(init.headers ?? undefined)
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (branchIdEffective && !headers.has('X-Branch-Id')) {
    headers.set('X-Branch-Id', branchIdEffective)
  }
  const url = buildUrl(path)
  return fetch(url, { ...init, headers })
}

export async function apiJson<T>(
  path: string,
  init: RequestInit = {},
  branchIdEffective: string | null,
  token?: string | null,
): Promise<T> {
  const headers = new Headers(init.headers ?? undefined)
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await apiFetch(path, { ...init, headers }, branchIdEffective, token)
  const body = await readBody(res)
  if (!res.ok) throw new Error(unwrapMessage(body))
  return body as T
}

export async function loginRequest(body: LoginBody): Promise<LoginResponse> {
  return apiJson<LoginResponse>('/auth/login', { method: 'POST', body: JSON.stringify(body) }, null)
}

/**
 * Descarga binaria/Text (CSV, etc.) con auth; dispara `<a download>` en el navegador.
 */
export async function apiDownload(path: string, branchIdEffective: string | null, token: string | null, fallbackFilename: string): Promise<void> {
  const res = await apiFetch(path, { method: 'GET' }, branchIdEffective, token)
  if (!res.ok) {
    const body = await readBody(res)
    throw new Error(unwrapMessage(body))
  }
  let filename = fallbackFilename
  const cd = res.headers.get('Content-Disposition')
  if (cd) {
    const quoted = /filename="([^"]+)"/i.exec(cd)
    const loose = /filename\*?=(?:UTF-8'')?([^;]+)/i.exec(cd)
    if (quoted?.[1]) filename = quoted[1].trim()
    else if (loose?.[1]) filename = decodeURIComponent(loose[1].replace(/"/g, '').trim())
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export type BranchRow = {
  id: string
  name: string
  address?: string | null
}

export async function fetchBranches(token: string): Promise<BranchRow[]> {
  return apiJson<BranchRow[]>('/branches', { method: 'GET' }, null, token)

}

export async function uploadProductImage(
  productId: string,
  file: File,
  branchIdEffective: string | null,
  token: string | null,
): Promise<void> {
  const fd = new FormData()
  fd.append('image', file)
  await apiJson(`/products/${productId}/image`, { method: 'POST', body: fd }, branchIdEffective, token)
}

export async function deleteProductImage(
  productId: string,
  branchIdEffective: string | null,
  token: string | null,
): Promise<void> {
  await apiJson(`/products/${productId}/image`, { method: 'DELETE' }, branchIdEffective, token)
}
