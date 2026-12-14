import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { homeForRole, useAuth, type Role } from "@/lib/auth";

type ProtectedRouteProps = {
  roles: Role[];
  children: ReactNode;
};

export function ProtectedRoute({ roles, children }: ProtectedRouteProps) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="mx-auto max-w-[820px] px-5 py-24">
        <p className="text-sm text-driftwood">Carregando sua sessão…</p>
      </div>
    );
  }

  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/entrar?next=${next}`} replace />;
  }

  if (!roles.includes(user.role)) {
    return <Navigate to={homeForRole(user.role)} replace />;
  }

  // Conta com senha provisoria: bloqueia tudo ate trocar.
  if (user.mustChangePassword && location.pathname !== "/trocar-senha") {
    return <Navigate to="/trocar-senha" replace />;
  }

  return <>{children}</>;
}
