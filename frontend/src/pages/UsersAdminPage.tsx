import { type FormEvent, useEffect, useState } from 'react';
import { apiJson } from '../api/client';
import { useAuth } from '../auth/AuthContext';

type UserRow = {
  id: string;
  email: string;
  role: string;
  fullName?: string | null;
  branchId?: string | null;
  active: boolean;
  createdAt: string;
};

export function UsersAdminPage() {
  const { token, branches, activeBranchId, ready, user: self } = useAuth();
  const [rows, setRows] = useState<UserRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'ADMIN' | 'CASHIER'>('CASHIER');
  const [branchId, setBranchId] = useState<string>('__none__');
  const [fullName, setFullName] = useState('');
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [eFullName, setEFullName] = useState('');
  const [eRole, setERole] = useState<'ADMIN' | 'CASHIER'>('CASHIER');
  const [eBranch, setEBranch] = useState<string>('__none__');
  const [eActive, setEActive] = useState(true);
  const [ePassword, setEPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const reload = async () => {
    if (!token) return;
    setBusy(true);
    setErr(null);
    try {
      const list = await apiJson<UserRow[]>('/users', { method: 'GET' }, null, token);
      setRows(list);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!token || !ready) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial tras auth ready
    void reload();
    // Omitimos `reload` en deps para no re-disparar mientras cambia cada render si token listo coincide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, ready]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- alinear alta de usuario con sucursal activa
    setBranchId((prev) =>
      prev === '__none__' && activeBranchId ? activeBranchId : prev,
    );
  }, [activeBranchId]);

  function startEdit(u: UserRow) {
    setEditingId(u.id);
    setEFullName(u.fullName ?? '');
    setERole(u.role === 'ADMIN' ? 'ADMIN' : 'CASHIER');
    setEBranch(u.branchId ?? '__none__');
    setEActive(u.active);
    setEPassword('');
  }

  function cancelEdit() {
    setEditingId(null);
    setEPassword('');
  }

  async function submitEdit(e: FormEvent) {
    e.preventDefault();
    if (!token || !editingId) return;
    setSaving(true);
    setErr(null);
    try {
      const body: Record<string, unknown> = {
        fullName: eFullName.trim().length ? eFullName.trim() : '',
        role: eRole,
        active: eActive,
        branchId: eBranch === '__none__' ? null : eBranch,
      };
      const p = ePassword.trim();
      if (p.length >= 6) body.password = p;
      await apiJson<UserRow>(
        `/users/${editingId}`,
        { method: 'PATCH', body: JSON.stringify(body) },
        null,
        token,
      );
      cancelEdit();
      await reload();
    } catch (err2) {
      setErr(err2 instanceof Error ? err2.message : String(err2));
    } finally {
      setSaving(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!token || !password || !email.trim()) return;
    setCreating(true);
    setErr(null);
    try {
      const body = {
        email: email.trim().toLowerCase(),
        password,
        role,
        fullName: fullName.trim() || undefined,
        branchId: branchId === '__none__' ? null : branchId,
      };
      await apiJson<UserRow>(
        '/users',
        {
          method: 'POST',
          body: JSON.stringify(body),
        },
        null,
        token,
      );
      setEmail('');
      setPassword('');
      setFullName('');
      await reload();
    } catch (e3) {
      setErr(e3 instanceof Error ? e3.message : String(e3));
    } finally {
      setCreating(false);
    }
  }

  const isSelf = (id: string) => self?.id === id;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-white">Usuarios</h1>
        <p className="text-sm text-slate-500">
          Alta y mantenimiento (ADMIN). Lista global; sucursal opcional; desactivación bloqueada para tu propia cuenta.
        </p>
      </div>

      {err && (
        <p className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{err}</p>
      )}

      <section className="rounded border border-surface-border bg-surface-raised p-4">
        <h2 className="text-sm font-semibold text-white">Crear cuenta</h2>
        <form className="mt-3 grid max-w-lg gap-3" onSubmit={(e) => void submit(e)}>
          <label className="block text-xs text-slate-400">
            Correo *
            <input
              required
              type="email"
              autoComplete="off"
              className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1.5 text-sm text-white"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="block text-xs text-slate-400">
            Contraseña * (≥6)
            <input
              required
              minLength={6}
              type="password"
              autoComplete="new-password"
              className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1.5 text-sm text-white"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label className="block text-xs text-slate-400">
            Nombre visible
            <input
              className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1.5 text-sm text-white"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </label>
          <label className="block text-xs text-slate-400">
            Rol *
            <select
              value={role}
              onChange={(e) =>
                setRole(e.target.value === 'ADMIN' ? 'ADMIN' : 'CASHIER')
              }
              className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1.5 text-sm text-white"
            >
              <option value="CASHIER">Cajero(a)</option>
              <option value="ADMIN">Administrador(a)</option>
            </select>
          </label>
          <label className="block text-xs text-slate-400">
            Sede asignada
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="mt-1 w-full rounded border border-surface-border bg-surface px-2 py-1.5 text-sm text-white"
            >
              <option value="__none__">— sin sede —</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            disabled={creating || !token}
            className="rounded bg-accent px-4 py-2 text-sm font-medium text-surface hover:bg-sky-400 disabled:opacity-50"
          >
            {creating ? 'Creando…' : 'Crear usuario'}
          </button>
        </form>
      </section>

      <section className="rounded border border-surface-border bg-surface-raised p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-white">Lista</h2>
          <button
            type="button"
            disabled={busy}
            className="text-xs text-accent hover:underline disabled:opacity-50"
            onClick={() => void reload()}
          >
            Actualizar
          </button>
        </div>
        <div className="mt-3 space-y-2">
          {rows.map((u) => (
            <div
              key={u.id}
              className="rounded border border-surface-border bg-surface px-3 py-2 text-xs text-slate-300"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-medium text-slate-100">{u.email}</span>{' '}
                  <span className="font-mono text-accent">{u.role}</span>{' '}
                  <span className="text-[10px] text-slate-600">
                    branch {u.branchId?.slice(0, 8) ?? 'none'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span
                    className={
                      u.active
                        ? 'text-emerald-400'
                        : 'text-slate-500 line-through decoration-slate-500'
                    }
                  >
                    {u.active ? 'activo' : 'inactivo'}
                  </span>
                  <button
                    type="button"
                    className="text-accent hover:underline"
                    onClick={() => startEdit(u)}
                  >
                    Editar
                  </button>
                </div>
              </div>
              {editingId === u.id && (
                <form className="mt-3 grid max-w-xl gap-2 border-t border-surface-border pt-3" onSubmit={(e) => void submitEdit(e)}>
                  <label className="text-slate-500">
                    Nombre
                    <input
                      className="mt-1 w-full rounded border border-surface-border bg-surface-raised px-2 py-1 text-white"
                      value={eFullName}
                      onChange={(e) => setEFullName(e.target.value)}
                    />
                  </label>
                  <label className="text-slate-500">
                    Rol
                    <select
                      className="mt-1 w-full rounded border border-surface-border bg-surface-raised px-2 py-1 text-white"
                      value={eRole}
                      onChange={(e) =>
                        setERole(e.target.value === 'ADMIN' ? 'ADMIN' : 'CASHIER')
                      }
                    >
                      <option value="CASHIER">Cajero(a)</option>
                      <option value="ADMIN">Administrador(a)</option>
                    </select>
                  </label>
                  <label className="text-slate-500">
                    Sede
                    <select
                      className="mt-1 w-full rounded border border-surface-border bg-surface-raised px-2 py-1 text-white"
                      value={eBranch}
                      onChange={(e) => setEBranch(e.target.value)}
                    >
                      <option value="__none__">— sin sede —</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={eActive}
                      disabled={isSelf(u.id)}
                      onChange={(e) => setEActive(e.target.checked)}
                    />
                    <span>Cuenta activa {isSelf(u.id) ? '(tu usuario no puede desactivarse aquí)' : ''}</span>
                  </label>
                  <label className="text-slate-500">
                    Nueva contraseña (vacío = no cambia; mín. 6)
                    <input
                      type="password"
                      autoComplete="new-password"
                      className="mt-1 w-full rounded border border-surface-border bg-surface-raised px-2 py-1 text-white"
                      value={ePassword}
                      onChange={(e) => setEPassword(e.target.value)}
                    />
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={saving || !token}
                      className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-surface hover:bg-sky-400 disabled:opacity-50"
                    >
                      {saving ? 'Guardando…' : 'Guardar cambios'}
                    </button>
                    <button type="button" className="text-sm text-slate-400 hover:text-white" onClick={cancelEdit}>
                      Cancelar
                    </button>
                  </div>
                </form>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
