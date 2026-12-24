-- Permissões do bate_certo_app para a gestão de empresas, utilizadores e acessos (#52; ADR-003,
-- secções 2 e 3). Escrita à mão (drizzle-kit generate --custom): o esquema do Drizzle não descreve
-- as permissões. São tabelas do gabinete: sem RLS por empresa.

-- O administrador cria empresas e muda-lhes o nome e o NIF. Nunca as apaga (é um ticket próprio,
-- com exportação e confirmação dupla; ADR-004, secção 6) nem as muda de gabinete: o UPDATE é só
-- nessas duas colunas.
GRANT INSERT, UPDATE ("nome", "nif") ON "empresa" TO bate_certo_app;
--> statement-breakpoint
-- Dar um acesso cria a linha e retirá-lo apaga-a; o registo do gabinete guarda as duas coisas.
GRANT SELECT, INSERT, DELETE ON "acesso" TO bate_certo_app;
