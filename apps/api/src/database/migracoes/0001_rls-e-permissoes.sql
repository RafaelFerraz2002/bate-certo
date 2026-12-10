-- Separação por empresa na base de dados (ADR-003, secção 5; desenho do #49, 4.2 e 4.4).
-- Escrita à mão (drizzle-kit generate --custom): o esquema do Drizzle não descreve a RLS nem as permissões.

-- RLS na primeira tabela de negócio. Sem contexto, a regra recebe NULL (ligação nova) ou ''
-- (ligação reaproveitada); o NULLIF trata os dois da mesma forma: zero linhas e nenhuma escrita.
ALTER TABLE "conta_bancaria" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "por_empresa" ON "conta_bancaria" FOR ALL TO bate_certo_app
  USING (empresa_id = ANY (NULLIF(current_setting('app.empresas', true), '')::bigint[]))
  WITH CHECK (empresa_id = ANY (NULLIF(current_setting('app.empresas', true), '')::bigint[]));
--> statement-breakpoint
-- O utilizador da aplicação só tem o que precisa: ler e escrever nas tabelas de negócio e ler as
-- do gabinete. Não é dono de nada e não cria tabelas.
GRANT SELECT, INSERT, UPDATE, DELETE ON "conta_bancaria" TO bate_certo_app;
--> statement-breakpoint
GRANT SELECT ON "gabinete", "empresa" TO bate_certo_app;
