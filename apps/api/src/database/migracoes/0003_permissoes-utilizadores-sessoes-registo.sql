-- Permissões do bate_certo_app nas tabelas do login e do registo do gabinete (#166; ADR-003,
-- secções 1 e 3; ADR-004, secção 3). Escrita à mão (drizzle-kit generate --custom): o esquema do
-- Drizzle não descreve as permissões. São tabelas do gabinete: sem RLS por empresa.

-- Os utilizadores desativam-se, nunca se apagam (GL-06): sem DELETE.
GRANT SELECT, INSERT, UPDATE ON "utilizador" TO bate_certo_app;
--> statement-breakpoint
-- Entrar cria a sessão, cada pedido renova a última atividade e sair apaga-a (#51).
GRANT SELECT, INSERT, UPDATE, DELETE ON "sessao" TO bate_certo_app;
--> statement-breakpoint
-- O registo só se acrescenta: nem um erro no código nem alguém com a conta da app apaga o rasto.
GRANT SELECT, INSERT ON "registo_gabinete" TO bate_certo_app;
