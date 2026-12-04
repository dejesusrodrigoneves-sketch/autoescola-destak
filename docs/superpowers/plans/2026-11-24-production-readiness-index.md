# Destak — Production Readiness: Execution Index

**Spec comum:** `docs/superpowers/specs/2026-11-24-production-readiness-design.md`

## Ordem obrigatória

1. **Pacote A — Integridade financeira e notificações**  
   `2026-11-24-financial-integrity.md`  
   Corrige perdas de webhook, duplicidade de checkout/WhatsApp e retomada de estorno.

2. **Pacote B — Autenticação e configuração segura**  
   `2026-11-24-auth-production-security.md`  
   Aplica autorização no servidor, revogação real de sessão, boot seguro e validações administrativas.

3. **Pacote C — UI/UX e atualização de conteúdo**  
   `2026-11-24-admin-public-ux.md`  
   Corrige regressões, elimina rebuild manual para a tela pública e melhora formulários, acessibilidade e listas.

4. **Pacote D — Privacidade, E2E e go-live**  
   `2026-11-24-privacy-e2e-go-live.md`  
   Fecha ciclo de mídia/retenção, observabilidade e evidências operacionais de produção.

## Regras de execução

- Cada pacote é aprovado e mergeado antes do próximo; não abrir os quatro em paralelo na mesma árvore.
- Cada task começa com teste falhando e termina com teste passando, verificações do pacote e commit separado.
- Migrações são aplicadas primeiro em desenvolvimento; backup e rollback são registrados antes de produção.
- O responsável executa comandos, migrations, testes e commits e cola qualquer erro para análise.
- `pnpm typecheck`, `pnpm lint` e os testes dos pacotes afetados são obrigatórios em todo commit que compartilha interfaces.
- Mudanças de layout além das correções comportamentais exigem mockup aprovado separadamente.

## Gates de aceite

- **A:** nenhum evento perdido/duplicado nos testes; nenhuma notificação síncrona no webhook.
- **B:** token provisório/antigo não acessa APIs protegidas; produção não sobe com segredo fraco ou ausente.
- **C:** publicar texto/plano atualiza a tela sem rebuild; fluxos críticos passam por teclado e leitor de tela.
- **D:** pipeline verde, mídia não pública antes do consentimento e checklist de go-live evidenciado.
