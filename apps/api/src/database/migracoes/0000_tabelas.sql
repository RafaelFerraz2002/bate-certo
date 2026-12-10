CREATE TABLE "conta_bancaria" (
	"empresa_id" bigint NOT NULL,
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "conta_bancaria_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"iban" text NOT NULL,
	"conta_contabilistica" text,
	CONSTRAINT "conta_bancaria_empresa_e_id_unico" UNIQUE("empresa_id","id"),
	CONSTRAINT "conta_bancaria_empresa_iban_unico" UNIQUE("empresa_id","iban"),
	CONSTRAINT "conta_bancaria_empresa_conta_contabilistica_unica" UNIQUE("empresa_id","conta_contabilistica"),
	CONSTRAINT "conta_bancaria_iban_forma" CHECK ("conta_bancaria"."iban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
	CONSTRAINT "conta_bancaria_conta_contabilistica_forma" CHECK ("conta_bancaria"."conta_contabilistica" ~ '^12[0-9]*$')
);
--> statement-breakpoint
CREATE TABLE "empresa" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "empresa_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"gabinete_id" bigint NOT NULL,
	"nome" text NOT NULL,
	"nif" text NOT NULL,
	CONSTRAINT "empresa_gabinete_nif_unico" UNIQUE("gabinete_id","nif"),
	CONSTRAINT "empresa_nif_forma" CHECK ("empresa"."nif" ~ '^[0-9]{9}$')
);
--> statement-breakpoint
CREATE TABLE "gabinete" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "gabinete_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"nome" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "conta_bancaria" ADD CONSTRAINT "conta_bancaria_empresa_id_empresa_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresa"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "empresa" ADD CONSTRAINT "empresa_gabinete_id_gabinete_id_fk" FOREIGN KEY ("gabinete_id") REFERENCES "public"."gabinete"("id") ON DELETE no action ON UPDATE no action;