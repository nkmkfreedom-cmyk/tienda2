import { type FormEvent, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

export function LoginPage() {
  const { token, ready, login } = useAuth();
  const [email, setEmail] = useState('admin@tienda.demo');
  const [password, setPassword] = useState('Admin123!');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (token) {
    if (!ready) return <div className="text-center text-sm text-slate-500">Sincronizando sucursal…</div>;
    return <Navigate to="/" replace />;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await login(email, password);
    } catch (x) {
      setErr(x instanceof Error ? x.message : 'No se pudo iniciar sesión');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface p-4">
      <form
        onSubmit={(e) => void submit(e)}
        className="w-full max-w-sm space-y-4 rounded-lg border border-surface-border bg-surface-raised p-6 shadow-xl"
      >
        <h1 className="text-center text-xl font-semibold text-white">Iniciar sesión</h1>
        <p className="text-center text-xs text-slate-500">
          API{' '}
          <code className="text-slate-400">{import.meta.env.VITE_API_URL ?? 'http://localhost:4000'}</code>
        </p>
        <label className="block">
          <span className="text-xs text-slate-400">Email</span>
          <input
            autoComplete="username"
            className="mt-1 w-full rounded border border-surface-border bg-surface px-3 py-2 text-white focus:border-accent focus:outline-none"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>
        <label className="block">
          <span className="text-xs text-slate-400">Contraseña</span>
          <input
            autoComplete="current-password"
            className="mt-1 w-full rounded border border-surface-border bg-surface px-3 py-2 text-white focus:border-accent focus:outline-none"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {err && <p className="rounded bg-rose-500/15 px-2 py-1 text-xs text-rose-200">{err}</p>}
        <button
          disabled={busy}
          type="submit"
          className="w-full rounded bg-accent px-4 py-2 font-medium text-slate-950 hover:bg-sky-300 disabled:opacity-50"
        >
          Entrar
        </button>
      </form>
    </div>
  );
}
