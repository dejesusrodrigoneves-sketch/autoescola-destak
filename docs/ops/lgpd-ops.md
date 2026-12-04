# Q-25 / LGPD — operação: incidentes e pedidos do titular

Versão 2026-11-19. Prazos aprovados pelo dono: guarda fiscal 5 anos, relação 2 anos, logs 6 meses, mídia até revogação, backup 30 dias.

## 1. Encarregado (DPO) — art. 41, LGPD

- O e-mail do encarregado é configurado pelo admin em **Site → Contato e WhatsApp → "E-mail do encarregado de dados (DPO)"** (`legal.dpoEmail`) e aparece automaticamente na página `/privacidade`.
- O encarregado responde aos pedidos do titular pelo mesmo canal.

## 2. Pedido do titular (art. 18–19, LGPD) — prazo de 15 dias

Quando alguém pedir acesso, correção, exclusão, portabilidade ou revogação:

1. Registrar o pedido (data, canal, titular identificado por CPF/e-mail, pedido específico).
2. Verificar identidade (CPF + e-mail cadastrado).
3. Executar:
   - **Acesso/portabilidade:** exportar os dados do aluno (ficha, aulas, cobranças) em formato legível.
   - **Correção:** editar no painel do admin.
   - **Revogação de consentimento:** desmarcar `consentWhatsapp` / remover publicação de mídia (`CarouselItem.published = false`).
   - **Eliminação (implementada em 2026-11-21):** `DELETE /admin/students/:id`. Se o aluno tem cobranças, o sistema **anonimiza** (nome/e-mail/CPF/telefone/responsável apagados, `deletedAt` marcado, sessões revogadas) e mantém os registros fiscais por **5 anos** (art. 16, II). Sem cobranças, apaga tudo de vez. A lista do admin esconde removidos por padrão (`?includeRemoved=true` mostra).
4. Responder ao titular em **até 15 dias** com o que foi feito.

## 3. Incidente de segurança (art. 48, LGPD)

Em caso de vazamento ou acesso não autorizado que afete dados pessoais:

1. **Contenção imediata:** revogar sessões suspeitas, rotacionar chaves expostas, bloquear acesso.
2. **Avaliar em até 24h:** quais dados, quantos titulares, qual severidade.
3. **Comunicar a ANPD** dentro do prazo definido por ela, com descrição do incidente, dados afetados, medidas tomadas e contato do DPO.
4. **Comunicar os titulares afetados** quando houver risco relevante, pelo canal cadastrado (e-mail/WhatsApp com consentimento).
5. Registrar tudo no `AuditLog` e revisar a causa raiz.

## 4. Retenção e backup (Q-25 aprovada)

| Item | Prazo |
|---|---|
| Dados fiscais e financeiros (cobranças pagas, estornos) | 5 anos (exigência tributária, art. 16, II) |
| Dados cadastrais, de contato e de aulas | 2 anos após o fim da relação (art. 16, I) |
| Logs de acesso (IP, data) | 6 meses |
| Foto/depoimento e consentimentos de mídia/WhatsApp | até revogação |
| Backups do banco | 30 dias, com restauração testada antes do go-live |

- Backup diário automático do Supabase (Point-in-Time Recovery habilitado no projeto de produção).
- Teste de restauração: restaurar o backup em um projeto descartável e conferir `/health` + login + listagem de planos.

## 5. Menores (art. 14, LGPD)

- Aluno menor de 18 anos exige `guardianName` + `guardianCpf` + `guardianConsentAt` no cadastro — o servidor recusa com 422 se faltar.
- O responsável legal exerce os direitos do titular pelo canal do DPO.
