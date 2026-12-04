import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/lib/api";
import { AreaShell } from "./AreaShell";

type Notification = {
  id: string;
  template: string;
  destination: string;
  body: string;
  status: string;
  attempts: number;
  error: string | null;
  relatedType: string | null;
  relatedId: string | null;
  createdAt: string;
  sentAt: string | null;
};

type ConnectionStatus = {
  configured: boolean;
  simulated?: boolean;
  instanceName: string;
  exists: boolean;
  state: string | null;
};

type QrCode = {
  state: string;
  base64: string | null;
  code: string | null;
  pairingCode: string | null;
};

const statusLabel: Record<string, string> = {
  QUEUED: "na fila",
  SENDING: "enviando",
  SENT: "enviada",
  FAILED: "falhou",
  SKIPPED: "ignorada",
};

function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message;
  return "Não foi possível concluir. Tente de novo.";
}

/** Card de conexao do WhatsApp: so aparece para ADMIN (a rota ja e so-ADMIN). */
function ConnectionCard() {
  const [status, setStatus] = useState<ConnectionStatus | null>(null);
  const [qr, setQr] = useState<QrCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [instanceName, setInstanceName] = useState("destak");
  const [phone, setPhone] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<ConnectionStatus>("/admin/whatsapp/status");
      setStatus(data);
      if (data.instanceName) setInstanceName(data.instanceName);
      setError(null);

      if (data.exists && data.state && data.state !== "open") {
        const qrData = await apiFetch<QrCode>("/admin/whatsapp/qrcode").catch(() => null);
        setQr(qrData);
      } else if (data.state === "open") {
        setQr(null);
      }
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    void load();
    // polling de 5s enquanto nao estiver open
    const timer = setInterval(() => {
      void load();
    }, 5000);
    return () => clearInterval(timer);
  }, [load]);

  async function createInstance() {
    setBusy(true);
    setError(null);

    try {
      await apiFetch("/admin/whatsapp/instance", {
        method: "POST",
        body: JSON.stringify({ instanceName: instanceName.trim(), ...(phone ? { number: phone } : {}) }),
      });
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function reconnect() {
    setBusy(true);
    setError(null);

    try {
      const result = await apiFetch<QrCode>("/admin/whatsapp/reconnect", { method: "POST" });
      setQr(result);
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const open = status?.state === "open";

  return (
    <section className="flex flex-col gap-3 rounded-[6px] bg-spice p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
          Conexão do WhatsApp (Evolution API)
        </span>
        {status === null ? (
          <span className="opacity-70 text-sm">carregando…</span>
        ) : status.simulated ? (
          <span className="rounded-full border border-cardamom px-3 py-1 text-[10px] uppercase tracking-[0.12em]">
            simulado (sem EVOLUTION_* no ambiente)
          </span>
        ) : open ? (
          <span className="rounded-full bg-gold px-3 py-1 text-[10px] uppercase tracking-[0.12em] text-clove">
            conectado
          </span>
        ) : status.exists ? (
          <span className="rounded-full border border-chili px-3 py-1 text-[10px] uppercase tracking-[0.12em] text-[#ffb3c9]">
            {status.state ?? "desconectado"}
          </span>
        ) : (
          <span className="rounded-full border border-cardamom px-3 py-1 text-[10px] uppercase tracking-[0.12em] opacity-80">
            sem instância
          </span>
        )}
        <span className="text-[11px] opacity-65">instância: {status?.instanceName ?? "—"}</span>

        {status?.exists && !open ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void reconnect()}
            className="ml-auto rounded-full border border-gold px-4 py-1.5 text-[10px] uppercase tracking-[0.1em] hover:bg-gold/10 disabled:opacity-50"
          >
            Refazer conexão
          </button>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="text-xs text-[#ff9db8]">
          {error}
        </p>
      ) : null}

      {/* Sem instancia: formulario de criacao (instancia unica — so aparece uma vez) */}
      {status?.exists === false ? (
        <div className="flex flex-col gap-3 border-t border-dotted border-gold/25 pt-3">
          <p className="text-[12px] opacity-75">
            Crie a instância do WhatsApp da escola. Depois de criada, aqui só aparece o QR e o
            estado — não dá para criar outra.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
                Nome da instância
              </span>
              <input
                value={instanceName}
                onChange={(event) => setInstanceName(event.target.value)}
                className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
                Número do WhatsApp (o 55 entra sozinho)
              </span>
              <input
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                inputMode="tel"
                placeholder="(11) 91234-5678"
                className="rounded-full border border-cardamom bg-transparent px-4 py-2.5 text-sm outline-none focus:border-gold"
              />
            </label>
          </div>
          <div>
            <button
              type="button"
              disabled={busy || !instanceName.trim()}
              onClick={() => void createInstance()}
              className="rounded-full bg-gold px-5 py-2.5 font-display text-xs uppercase tracking-[0.1em] text-clove hover:bg-gold/90 disabled:opacity-60"
            >
              {busy ? "Criando…" : "Criar instância e gerar QR"}
            </button>
          </div>
        </div>
      ) : null}

      {/* QR para leitura no WhatsApp */}
      {status?.exists && !open && qr?.base64 ? (
        <div className="flex flex-col items-center gap-2 border-t border-dotted border-gold/25 pt-3">
          <p className="text-[11px] uppercase tracking-[0.12em] opacity-70">
            Leia com o WhatsApp: Aparelhos conectados → Vincular aparelho
          </p>
          <img
            src={qr.base64.startsWith("data:") ? qr.base64 : `data:image/png;base64,${qr.base64}`}
            alt="QR Code para conectar o WhatsApp"
            width={220}
            height={220}
            className="rounded-[6px] bg-white p-2"
          />
          {qr.pairingCode ? (
            <p className="text-[12px] opacity-80">
              ou use o código de pareamento: <b className="tracking-[0.2em]">{qr.pairingCode}</b>
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export function AdminNotifications() {
  const [items, setItems] = useState<Notification[] | null>(null);
  const [status, setStatus] = useState<ConnectionStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, conn] = await Promise.all([
        apiFetch<Notification[]>("/admin/notifications"),
        apiFetch<ConnectionStatus>("/admin/whatsapp/status"),
      ]);
      setItems(list);
      setStatus(conn);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function retry(id: string) {
    setBusy(true);

    try {
      await apiFetch(`/admin/notifications/${id}/retry`, { method: "POST" });
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function flush() {
    setBusy(true);

    try {
      await apiFetch<{ sent: number }>("/admin/notifications/flush", { method: "POST" });
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AreaShell
      title="Notificações"
      subtitle="Conexão do WhatsApp da escola e avisos automáticos. Visível somente para o administrador. O número e os textos são editáveis em Site → Contato e WhatsApp."
    >
      {error ? (
        <p role="alert" className="rounded-[6px] border border-chili/60 bg-chili/10 p-4 text-sm">
          {error}
        </p>
      ) : null}

      {/* Conexao do WhatsApp: criar instancia (unica), QR e estado */}
      <ConnectionCard />

      <section className="flex flex-wrap items-center gap-3 rounded-[6px] bg-spice p-5 text-sm">
        <span className="text-[10px] uppercase tracking-[0.12em] opacity-70">
          Fila de envios
        </span>
        <span className="text-[11px] opacity-65">
          {status === null ? "…" : status.simulated ? "modo simulado" : status.state === "open" ? "conectado" : "desconectado"}
        </span>

        <button
          type="button"
          disabled={busy}
          onClick={() => void flush()}
          className="ml-auto rounded-full border border-gold px-4 py-1.5 text-[10px] uppercase tracking-[0.1em] hover:bg-gold/10 disabled:opacity-50"
        >
          Enviar fila agora
        </button>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-display text-2xl uppercase">Envios</h2>

        {items === null ? (
          <p className="text-sm opacity-70">Carregando…</p>
        ) : items.length === 0 ? (
          <p className="text-sm opacity-70">
            Nenhum envio ainda. Quando um pagamento for confirmado, aparece aqui.
          </p>
        ) : (
          items.map((item) => (
            <article
              key={item.id}
              className="flex flex-col gap-2 rounded-[6px] bg-spice p-4 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-cardamom px-3 py-1 text-[10px] uppercase tracking-[0.12em]">
                    {item.template}
                  </span>
                  <span className="rounded-full border border-cardamom px-3 py-1 text-[10px] uppercase tracking-[0.12em] opacity-85">
                    {statusLabel[item.status] ?? item.status}
                  </span>
                  {item.attempts > 0 ? (
                    <span className="text-[11px] opacity-60">
                      tentativas: {item.attempts}
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] opacity-60">
                    {new Date(item.createdAt).toLocaleString("pt-BR")}
                  </span>
                  {(item.status === "FAILED" || item.status === "SKIPPED") ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void retry(item.id)}
                      className="rounded-full border border-gold px-3 py-1.5 text-[10px] uppercase tracking-[0.1em] hover:bg-gold/10 disabled:opacity-50"
                    >
                      Reenviar
                    </button>
                  ) : null}
                </div>
              </div>

              <p className="text-[12px] opacity-70">
                para {item.destination || "—"}
                {item.sentAt ? ` · enviada em ${new Date(item.sentAt).toLocaleString("pt-BR")}` : ""}
              </p>

              {item.body ? (
                <p className="rounded-[6px] bg-clove p-3 text-[13px] leading-relaxed opacity-90">
                  {item.body}
                </p>
              ) : null}

              {item.error ? (
                <p role="alert" className="text-[12px] text-[#ff9db8]">
                  {item.error}
                </p>
              ) : null}
            </article>
          ))
        )}
      </section>
    </AreaShell>
  );
}
