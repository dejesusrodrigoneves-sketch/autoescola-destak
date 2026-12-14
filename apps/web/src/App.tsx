import { useEffect, useState } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import { publicRoutes } from "./content/routes";
import { AuthProvider } from "./lib/auth";
import { CONTENT_CHANGED_EVENT, loadPublicContent } from "./lib/public-content";
import { Footer, Header, WhatsAppFab } from "./components/layout";
import { Hero } from "./sections/Hero";
import { Plans } from "./sections/Plans";
import { SocialProof } from "./sections/SocialProof";
import { Faq } from "./sections/Faq";
import { Contact, FinalCta, HowItWorks, Services, TrustBand } from "./sections/Blocks";
import { Divider } from "./components/ui";
import { NotFound } from "./routes/NotFound";
import { PrivacyPage, TermsPage } from "./routes/LegalPages";
import { Login } from "./routes/Login";
import { FirstAccess } from "./routes/FirstAccess";
import { Checkout } from "./routes/Checkout";
import { PaymentStatus } from "./routes/PaymentStatus";
import { ProtectedRoute } from "./routes/ProtectedRoute";
import { StudentArea } from "./routes/StudentArea";
import { AdminArea } from "./routes/AdminArea";
import { AdminPlans } from "./routes/AdminPlans";
import { AdminContent } from "./routes/AdminContent";
import { AdminStudents } from "./routes/AdminStudents";
import { AdminLessons } from "./routes/AdminLessons";
import { AdminInstructors } from "./routes/AdminInstructors";
import { AdminCharges } from "./routes/AdminCharges";
import { AdminNotifications } from "./routes/AdminNotifications";
import { AdminProof } from "./routes/AdminProof";
import { ChangePassword } from "./routes/ChangePassword";
import { AdminStudentDetail } from "./routes/AdminStudentDetail";
import { AdminSettings } from "./routes/AdminSettings";
import { AdminAccess } from "./routes/AdminAccess";
import { InstructorArea } from "./routes/InstructorArea";
import { seo, applyContent } from "./content/landing";

function useDocumentMeta() {
  const { pathname } = useLocation();

  useEffect(() => {
    // Rotas com parâmetro (/comprar/:id, /pagamento/:token) usam o prefixo.
    const prefix = `/${pathname.split("/")[1] ?? ""}`;
    const prefixWithParam = prefix.endsWith("/:id") ? prefix : `${prefix}/:id`;
    const meta = seo[pathname] ?? seo[prefix] ?? seo[prefixWithParam] ?? seo["/404"];
    if (!meta) return;

    document.title = meta.title;

    const description = document.querySelector('meta[name="description"]');
    if (description) description.setAttribute("content", meta.description);

    let robots = document.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement("meta");
      robots.setAttribute("name", "robots");
      document.head.appendChild(robots);
    }
    robots.setAttribute("content", meta.noindex ? "noindex, nofollow" : "index, follow");
  }, [pathname]);
}

function Landing() {
  return (
    <>
      <Hero />
      <TrustBand />
      <Services />
      <Divider />
      <HowItWorks />
      <Divider />
      <Plans />
      <Divider />
      <SocialProof />
      <Divider />
      <Faq />
      <Divider />
      <Contact />
      <FinalCta />
    </>
  );
}

function Shell() {
  useDocumentMeta();

  // Revalida o conteudo publicado em runtime (stale-while-revalidate): apos
  // montar, ao focar a janela, ao voltar a ficar visivel e quando o admin
  // publicar algo (evento destak:content-changed). O prerender continua valendo
  // para SEO; a tela nao depende mais de rebuild para refletir publicacoes.
  const [contentRevision, setContentRevision] = useState(0);

  useEffect(() => {
    let active = true;
    let inflight = false;
    let lastFetchAt = 0;
    // TTL da revalidacao automatica: evita rajadas de fetch a cada alt+tab no dev
    // e a cada troca de aba do visitante. O evento content-changed (admin) ignora.
    const REVALIDATE_TTL_MS = 60_000;

    const signature = (payload: Awaited<ReturnType<typeof loadPublicContent>>) =>
      payload ? JSON.stringify(payload) : "";

    let lastSignature = "";

    const revalidate = async (force = false) => {
      if (inflight || !active) return;
      if (!force && Date.now() - lastFetchAt < REVALIDATE_TTL_MS) return;
      inflight = true;
      try {
        const payload = await loadPublicContent();
        lastFetchAt = Date.now();
        if (payload && active) {
          // So bumpa a revision quando o conteudo realmente mudou: evita
          // re-render global em resposta identica (stale-while-revalidate).
          const next = signature(payload);
          applyContent(payload);
          if (next !== lastSignature) {
            lastSignature = next;
            setContentRevision((revision) => revision + 1);
          }
        }
      } catch {
        // API fora do ar: mantem o conteudo atual (stale).
      } finally {
        inflight = false;
      }
    };

    void revalidate(true);

    const onFocus = () => void revalidate();
    const onVisible = () => {
      if (document.visibilityState === "visible") void revalidate();
    };
    const onChanged = () => void revalidate(true);

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(CONTENT_CHANGED_EVENT, onChanged);

    return () => {
      active = false;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(CONTENT_CHANGED_EVENT, onChanged);
    };
  }, []);

  return (
    <div
      className="flex min-h-dvh flex-col bg-parchment font-ui text-ink"
      data-content-revision={contentRevision}
    >
      <Header />
      <main id="conteudo" className="flex-1">
        <Routes>
          <Route path={publicRoutes.home} element={<Landing />} />
          <Route path="/entrar" element={<Login />} />
          <Route path="/primeiro-acesso" element={<FirstAccess />} />
          <Route path="/comprar/:planId" element={<Checkout />} />
          <Route path="/pagamento/:token" element={<PaymentStatus />} />
          <Route
            path="/aluno"
            element={
              <ProtectedRoute roles={["STUDENT"]}>
                <StudentArea />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedRoute roles={["ADMIN"]}>
                <AdminArea />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/planos"
            element={
              <ProtectedRoute roles={["ADMIN"]}>
                <AdminPlans />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/conteudo"
            element={
              <ProtectedRoute roles={["ADMIN"]}>
                <AdminContent />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/alunos"
            element={
              <ProtectedRoute roles={["ADMIN"]}>
                <AdminStudents />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/aulas"
            element={
              <ProtectedRoute roles={["ADMIN"]}>
                <AdminLessons />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/instrutores"
            element={
              <ProtectedRoute roles={["ADMIN"]}>
                <AdminInstructors />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/cobrancas"
            element={
              <ProtectedRoute roles={["ADMIN"]}>
                <AdminCharges />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/notificacoes"
            element={
              <ProtectedRoute roles={["ADMIN"]}>
                <AdminNotifications />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/prova-social"
            element={
              <ProtectedRoute roles={["ADMIN"]}>
                <AdminProof />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/alunos/:id"
            element={
              <ProtectedRoute roles={["ADMIN"]}>
                <AdminStudentDetail />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/configuracoes"
            element={
              <ProtectedRoute roles={["ADMIN"]}>
                <AdminSettings />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/acessos"
            element={
              <ProtectedRoute roles={["ADMIN"]}>
                <AdminAccess />
              </ProtectedRoute>
            }
          />
          <Route
            path="/trocar-senha"
            element={<ChangePassword forced={true} />}
          />
          <Route
            path="/perfil/senha"
            element={
              <ProtectedRoute roles={["ADMIN", "INSTRUCTOR", "STUDENT"]}>
                <ChangePassword forced={false} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/instrutor"
            element={
              <ProtectedRoute roles={["INSTRUCTOR"]}>
                <InstructorArea />
              </ProtectedRoute>
            }
          />
          <Route
            path={publicRoutes.privacy}
            element={<PrivacyPage />}
          />
          <Route
            path={publicRoutes.terms}
            element={<TermsPage />}
          />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
      <WhatsAppFab />
    </div>
  );
}

export function AppRoutes() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
