-- RLS (Row Level Security) no Supabase — D-07
--
-- Por que: o Prisma cria as tabelas no schema `public`, e o Supabase expoe esse
-- schema pela API REST automatica (PostgREST). Sem RLS, qualquer pessoa com a
-- `anon key` (que e publica) consegue ler tudo, inclusive User.passwordHash.
--
-- Com RLS ligado e SEM politica, o PostgREST nao devolve nada. O Prisma continua
-- funcionando, porque conecta como dono das tabelas e dono ignora RLS.
--
-- Rode uma vez por projeto (destak-dev e, depois, destak-prod) no SQL Editor.

alter table "User"               enable row level security;
alter table "Session"            enable row level security;
alter table "PasswordResetToken" enable row level security;
alter table "Student"            enable row level security;
alter table "Instructor"         enable row level security;
alter table "Plan"               enable row level security;
alter table "PlanPriceHistory"   enable row level security;
alter table "SiteContent"        enable row level security;
alter table "SiteContentRevision" enable row level security;
alter table "SiteSetting"        enable row level security;
alter table "AuditLog"           enable row level security;

-- Conferir: todas devem aparecer com rowsecurity = true.
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;

-- Conferir que nao existe politica publica (o esperado e zero linhas).
select schemaname, tablename, policyname
from pg_policies
where schemaname = 'public';

-- Alternativa (mais radical): desligar a API REST do Supabase em
-- Settings > API > Exposed schemas, deixando apenas o schema usado.
-- Nao faca as duas coisas sem necessidade: RLS ja resolve o vazamento.

-- Bucket publico de midia (fotos/videos da prova social), usado pelo
-- endpoint POST /api/v1/admin/media:
--   Supabase > Storage > New bucket > nome: dados-destak > PUBLIC = ON
-- (em destak-dev use outro nome, ex.: dados-destak-dev, e ajuste SUPABASE_BUCKET)

