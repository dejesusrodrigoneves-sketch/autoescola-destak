import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";

type User = {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "INSTRUCTOR" | "STUDENT";
  status: string;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

type CreateResult = { id: string; provisionalPassword?: string };
type ResetResult = { provisionalPassword?: string };

function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message;
  return "Não foi possível concluir. Tente de novo.";
}

const roleLabel: Record<string, string> = {
  ADMIN: "Administrador",
  INSTRUCTOR: "Instrutor",
  STUDENT: "Aluno",
};

const statusLabel: Record<string, string> = {
  ACTIVE: "ativo",
  PENDING: "aguardando acesso",
  BLOCKED: "bloqueado",
  INACTIVE: "inativo",
};

export function AdminAccess() {
  const [users, setUsers] = useState<User[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showProvisional, setShowProvisional] = useState<string | null>(null);

  // Form: minha senha
  const [myPass, setMyPass] = useState("");
  const [myConfirm, setMyConfirm] = useState("");
  const [myError, setMyError] = useState<string | null>(null);

  // Form: criar acesso
  const [createName, setCreateName] = useState("");
  const [createEmail, setCreateEmail] = useState("");
  const [createRole, setCreateRole] = useState<"ADMIN" | "INSTRUCTOR">("ADMIN");
  const [createPass, setCreatePass] = useState("");
  const [createCurrent, setCreateCurrent] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<User[]>("/admin/users");
      setUsers(data);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveMyPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMyError(null);

    if (myPass.length < 8) {
      setMyError("Mínimo de 8 caracteres");
      return;
    }
    if (!/[A-Za-z]/.test(myPass) || !/\d/.test(myPass)) {
      setMyError("Precisa ter letra e número");
      return;
    }
    if (myPass !== myConfirm) {
      setMyError("As duas senhas não são iguais");
      return;
    }

    setBusy(true);
    try {
      await apiFetch<void>("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ newPassword: myPass }),
      });
      setMyPass("");
      setMyConfirm("");
      alert("Sua senha foi alterada.");
    } catch (cause) {
      setMyError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function createAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);

    if (!createName.trim() || !createEmail.trim()) {
      setCreateError("Nome e e-mail são obrigatórios");
      return;
    }
    if (createPass && (createPass.length < 8 || !/[A-Za-z]/.test(createPass) || !/\d/.test(createPass))) {
      setCreateError("Se informar senha, precisa ter 8+ chars, letra e número");
      return;
    }
    if (!createCurrent.trim()) {
      setCreateError("Informe sua senha atual para autorizar");
      return;
    }

    setBusy(true);
    try {
      const result = await apiFetch<CreateResult>("/admin/users", {
        method: "POST",
        body: JSON.stringify({
          name: createName.trim(),
          email: createEmail.trim().toLowerCase(),
          role: createRole,
          ...(createPass ? { password: createPass } : {}),
          currentPassword: createCurrent,
        }),
      });
      setCreateName("");
      setCreateEmail("");
      setCreatePass("");
      setCreateCurrent("");
      setShowProvisional(result.provisionalPassword ?? "—");
    } catch (cause) {
      setCreateError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(id: string, name: string) {
    const current = prompt(`Redefinir senha de ${name}.\nDigite sua senha atual para autorizar:`);
    if (!current) return;

    let newPass: string | undefined;
    const custom = prompt("Digite a nova senha (ou cancele para gerar uma provisória):");
    if (custom !== null && custom !== "") {
      if (custom.length < 8 || !/[A-Za-z]/.test(custom) || !/\d/.test(custom)) {
        alert("A senha precisa ter 8+ caracteres, letra e número.");
        return;
      }
      newPass = custom;
    }

    setBusy(true);
    try {
      const result = await apiFetch<ResetResult>(`/admin/users/${id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ currentPassword: current, ...(newPass ? { password: newPass } : {}) }),
      });
      setShowProvisional(result.provisionalPassword ?? "—");
    } catch (cause) {
      alert(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function sendPasswordLink(id: string, name: string) {
    if (!confirm(`Gerar link de primeiro acesso para ${name}? Válido por 24h, uso único.`)) return;

    setBusy(true);
    try {
      await apiFetch(`/admin/users/${id}/password-link`, { method: "POST" });
      alert("Link gerado. Copie o link da resposta da API (ou veja no log do servidor).");
    } catch (cause) {
      alert(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AreaShell
      title="Acessos e senhas"
      subtitle="Troque sua senha, crie novos administradores/instrutores com senha provisória, ou redefina a senha de qualquer usuário. A senha provisória aparece apenas uma vez — entregue pessoalmente."
    >
      {error ? (
        <p role="alert" className="rounded-[4px] border border-crimson/40 bg-crimson/10 p-4 text-sm text-crimson">
          {error}
        </p>
      ) : null}

      {showProvisional ? (
        <div className="rounded-[4px] border border-dashed border-amber/50 bg-amber/10 p-5" role="alert">
          <p className="font-mono text-[11px] uppercase tracking-[0.004em] text-amber mb-2">
            Senha provisória gerada — copie agora
          </p>
          <code className="prov rounded-[4px] border border-stone bg-parchment px-4 py-3 block font-mono text-base tracking-[0.02em] text-ink select-all">
            {showProvisional}
          </code>
          <p className="text-[11px] text-driftwood mt-2">
            Exibida apenas esta vez. Entregue ao usuário pessoalmente. No primeiro acesso ele será
            obrigado a trocar.
          </p>
          <button
            type="button"
            onClick={() => setShowProvisional(null)}
            className="mt-3 rounded-[4px] border border-stone px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink"
          >
            Fechar
          </button>
        </div>
      ) : null}

      <section className="grid gap-6 lg:grid-cols-2">
        <article className="rounded-[4px] border border-stone bg-bone p-5 shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.06)]">
          <h2 className="font-display text-lg font-medium tracking-[-0.01em] mb-4">Minha senha</h2>
          <form onSubmit={saveMyPassword} className="flex flex-col gap-3">
            <input
              type="password"
              placeholder="Nova senha"
              value={myPass}
              onChange={(e) => setMyPass(e.target.value)}
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
            <input
              type="password"
              placeholder="Confirmar nova senha"
              value={myConfirm}
              onChange={(e) => setMyConfirm(e.target.value)}
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
            <p className="text-[11px] text-mist">Você está logado, então não pedimos a senha antiga.</p>
            {myError ? <p className="text-xs text-crimson">{myError}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="rounded-[4px] border border-ink bg-ink px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-60"
            >
              {busy ? "Salvando…" : "Salvar minha senha"}
            </button>
          </form>
        </article>

        <article className="rounded-[4px] border border-stone bg-bone p-5 shadow-[0_14px_32px_rgba(0,0,0,0.10),0_0_0_1px_rgba(38,37,30,0.06)]">
          <h2 className="font-display text-lg font-medium tracking-[-0.01em] mb-4">Criar novo acesso</h2>
          <form onSubmit={createAccess} className="flex flex-col gap-3">
            <input
              placeholder="Nome completo"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
            <input
              type="email"
              placeholder="E-mail"
              value={createEmail}
              onChange={(e) => setCreateEmail(e.target.value)}
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
            <select
              value={createRole}
              onChange={(e) => setCreateRole(e.target.value as "ADMIN" | "INSTRUCTOR")}
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            >
              <option value="ADMIN">Administrador</option>
              <option value="INSTRUCTOR">Instrutor</option>
            </select>
            <input
              type="password"
              placeholder="Senha provisória (opcional — vazio = geramos)"
              value={createPass}
              onChange={(e) => setCreatePass(e.target.value)}
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
            <input
              type="password"
              placeholder="Sua senha atual (obrigatória para autorizar)"
              value={createCurrent}
              onChange={(e) => setCreateCurrent(e.target.value)}
              className="w-full rounded-[4px] border border-stone bg-parchment px-3 py-2.5 text-sm text-ink outline-none transition-colors placeholder:text-mist hover:border-ash focus:border-ink focus:ring-2 focus:ring-ink/20"
            />
            {createError ? <p className="text-xs text-crimson">{createError}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="rounded-[4px] border border-ink bg-ink px-5 py-2.5 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment transition-colors hover:border-driftwood hover:bg-driftwood disabled:opacity-60"
            >
              {busy ? "Criando…" : "Criar acesso"}
            </button>
          </form>
        </article>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-display text-xl font-medium tracking-[-0.01em]">Usuários</h2>

        {users === null ? (
          <p className="text-sm text-driftwood">Carregando…</p>
        ) : users.length === 0 ? (
          <p className="text-sm text-driftwood">Nenhum usuário.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone">
                  <th className="text-left py-2 px-3 font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Nome</th>
                  <th className="text-left py-2 px-3 font-mono text-[11px] uppercase tracking-[0.004em] text-ash">E-mail</th>
                  <th className="text-left py-2 px-3 font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Perfil</th>
                  <th className="text-left py-2 px-3 font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Situação</th>
                  <th className="text-left py-2 px-3 font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Último login</th>
                  <th className="text-left py-2 px-3 font-mono text-[11px] uppercase tracking-[0.004em] text-ash">Ações</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id} className="border-b border-stone">
                    <td className="py-3 px-3">{user.name}</td>
                    <td className="py-3 px-3 text-driftwood">{user.email}</td>
                    <td className="py-3 px-3">
                      <span className="inline-flex items-center rounded-[4px] border border-linen bg-linen px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.004em] text-ink">
                        {roleLabel[user.role]}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      {user.mustChangePassword ? (
                        <span className="inline-flex items-center rounded-[4px] bg-forest px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.004em] text-parchment">
                          1º acesso
                        </span>
                      ) : (
                        <span className="font-mono text-[11px] uppercase tracking-[0.004em] text-mist">
                          {statusLabel[user.status] ?? user.status}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-mist">
                      {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString("pt-BR") : "—"}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void resetPassword(user.id, user.name)}
                          className="rounded-[4px] border border-crimson/50 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.004em] text-crimson transition-colors hover:bg-crimson/10 disabled:opacity-50"
                        >
                          Redefinir senha
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void sendPasswordLink(user.id, user.name)}
                          className="rounded-[4px] border border-stone px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.004em] text-driftwood transition-colors hover:border-ash hover:text-ink disabled:opacity-50"
                        >
                          Link de acesso
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AreaShell>
  );
}