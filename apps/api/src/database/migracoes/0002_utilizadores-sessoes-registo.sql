CREATE TABLE "registo_gabinete" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "registo_gabinete_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"gabinete_id" bigint NOT NULL,
	"utilizador_id" bigint,
	"quando" timestamp with time zone DEFAULT now() NOT NULL,
	"acao" text NOT NULL,
	"objeto_tipo" text,
	"objeto_id" bigint,
	"antes" jsonb,
	"depois" jsonb,
	CONSTRAINT "registo_gabinete_acao_forma" CHECK ("registo_gabinete"."acao" ~ '^[a-z][a-z0-9_]*$'),
	CONSTRAINT "registo_gabinete_objeto_completo" CHECK (("registo_gabinete"."objeto_tipo" is null) = ("registo_gabinete"."objeto_id" is null))
);
--> statement-breakpoint
CREATE TABLE "sessao" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "sessao_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"utilizador_id" bigint NOT NULL,
	"token_hash" text NOT NULL,
	"criada_em" timestamp with time zone DEFAULT now() NOT NULL,
	"ultima_atividade" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessao_token_hash_unico" UNIQUE("token_hash"),
	CONSTRAINT "sessao_token_hash_forma" CHECK ("sessao"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "sessao_atividade_depois_da_criacao" CHECK ("sessao"."ultima_atividade" >= "sessao"."criada_em")
);
--> statement-breakpoint
CREATE TABLE "utilizador" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "utilizador_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"gabinete_id" bigint NOT NULL,
	"nome" text NOT NULL,
	"nome_utilizador" text NOT NULL,
	"hash_password" text NOT NULL,
	"papel" text NOT NULL,
	"password_temporaria" boolean DEFAULT true NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"falhas_seguidas" integer DEFAULT 0 NOT NULL,
	"ultima_falha" timestamp with time zone,
	CONSTRAINT "utilizador_gabinete_nome_utilizador_unico" UNIQUE("gabinete_id","nome_utilizador"),
	CONSTRAINT "utilizador_nome_preenchido" CHECK (btrim("utilizador"."nome", E' \t\n\r') <> ''),
	CONSTRAINT "utilizador_nome_utilizador_forma" CHECK ("utilizador"."nome_utilizador" ~ '^[a-z0-9.-]{3,32}$'),
	CONSTRAINT "utilizador_hash_password_forma" CHECK ("utilizador"."hash_password" like '$argon2id$%'),
	CONSTRAINT "utilizador_papel_valido" CHECK ("utilizador"."papel" in ('administrador', 'colaborador')),
	CONSTRAINT "utilizador_falhas_seguidas_nao_negativas" CHECK ("utilizador"."falhas_seguidas" >= 0)
);
--> statement-breakpoint
ALTER TABLE "registo_gabinete" ADD CONSTRAINT "registo_gabinete_gabinete_id_gabinete_id_fk" FOREIGN KEY ("gabinete_id") REFERENCES "public"."gabinete"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "registo_gabinete" ADD CONSTRAINT "registo_gabinete_utilizador_id_utilizador_id_fk" FOREIGN KEY ("utilizador_id") REFERENCES "public"."utilizador"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessao" ADD CONSTRAINT "sessao_utilizador_id_utilizador_id_fk" FOREIGN KEY ("utilizador_id") REFERENCES "public"."utilizador"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "utilizador" ADD CONSTRAINT "utilizador_gabinete_id_gabinete_id_fk" FOREIGN KEY ("gabinete_id") REFERENCES "public"."gabinete"("id") ON DELETE no action ON UPDATE no action;