import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  fetchBranches,
  getStoredBranchId,
  loginRequest,
  setStoredBranchId,
} from '../api/client';
import type { BranchRow } from '../api/client';

const LS_TOKEN = 'pos_token';
const LS_USER = 'pos_user';

export type UserProfile = {
  id: string;
  email: string;
  role: string;
  fullName?: string | null;
  branchId: string | null;
  branchName?: string | null;
};

export type AuthContextValue = {
  token: string | null;
  user: UserProfile | null;
  branches: BranchRow[];
  activeBranchId: string | null;
  /** Sesión y sucursales listas tras validar JWT con el servidor */
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  selectBranch: (id: string) => void;
};

const AuthCtx = createContext<AuthContextValue | null>(null);

function loadStored(): { token: string | null; user: UserProfile | null } {
  try {
    const t = localStorage.getItem(LS_TOKEN);
    const raw = localStorage.getItem(LS_USER);
    if (!t || !raw) return { token: null, user: null };
    return { token: t, user: JSON.parse(raw) as UserProfile };
  } catch {
    return { token: null, user: null };
  }
}

function resolveActiveBranch(params: {
  preference: string | null;
  userBranchId: string | null;
  branches: BranchRow[];
}): string | null {
  const ok = new Set(params.branches.map((b) => b.id));
  if (params.preference && ok.has(params.preference)) return params.preference;
  if (params.userBranchId && ok.has(params.userBranchId)) return params.userBranchId;
  return params.branches[0]?.id ?? null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const stored = loadStored();
  const [token, setToken] = useState<string | null>(stored.token);
  const [user, setUser] = useState<UserProfile | null>(stored.user);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [activeBranchId, setActiveBranchId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  /** Evita hacer depender `/branches` de `user` en el efecto principal; se sincroniza aparte. */
  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    let cancelled = false;

    async function syncBranches() {
      if (!token) {
        setBranches([]);
        setActiveBranchId(null);
        setStoredBranchId(null);
        setReady(true);
        return;
      }

      setReady(false);
      try {
        const list = await fetchBranches(token);
        if (cancelled) return;
        const branchIdGuess = userRef.current?.branchId ?? null;

        const next = resolveActiveBranch({
          preference: getStoredBranchId(),
          userBranchId: branchIdGuess,
          branches: list,
        });

        setBranches(list);
        setActiveBranchId(next);
        setStoredBranchId(next);
      } catch {
        if (!cancelled) {
          localStorage.removeItem(LS_TOKEN);
          localStorage.removeItem(LS_USER);
          setStoredBranchId(null);
          setBranches([]);
          setActiveBranchId(null);
          setToken(null);
          setUser(null);
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    }

    void syncBranches();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const loginFn = useCallback(async (email: string, password: string) => {
    const data = await loginRequest({ email: email.trim(), password });
    localStorage.setItem(LS_TOKEN, data.access_token);
    localStorage.setItem(LS_USER, JSON.stringify(data.user));
    userRef.current = data.user;
    setToken(data.access_token);
    setUser(data.user);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(LS_TOKEN);
    localStorage.removeItem(LS_USER);
    userRef.current = null;
    setStoredBranchId(null);
    setToken(null);
    setUser(null);
    setBranches([]);
    setActiveBranchId(null);
  }, []);

  const selectBranch = useCallback(
    (id: string) => {
      const valid = branches.some((b) => b.id === id);
      if (!valid) return;
      setActiveBranchId(id);
      setStoredBranchId(id);
    },
    [branches],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      token,
      user,
      branches,
      activeBranchId,
      ready,
      login: loginFn,
      logout,
      selectBranch,
    }),
    [token, user, branches, activeBranchId, ready, loginFn, logout, selectBranch],
  );

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- hook pareado con el provider
export function useAuth(): AuthContextValue {
  const v = useContext(AuthCtx);
  if (!v) throw new Error('useAuth debe usarse dentro de AuthProvider');

  return v;
}
