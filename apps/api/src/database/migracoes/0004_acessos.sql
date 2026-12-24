CREATE TABLE "acesso" (
	"gabinete_id" bigint NOT NULL,
	"utilizador_id" bigint NOT NULL,
	"empresa_id" bigint NOT NULL,
	"dado_por" bigint NOT NULL,
	"dado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "acesso_pk" PRIMARY KEY("utilizador_id","empresa_id")
);
--> statement-breakpoint
-- Os alvos das chaves estrangeiras compostas vêm antes delas (o drizzle-kit punha-os depois).
ALTER TABLE "empresa" ADD CONSTRAINT "empresa_gabinete_e_id_unico" UNIQUE("gabinete_id","id");--> statement-breakpoint
ALTER TABLE "utilizador" ADD CONSTRAINT "utilizador_gabinete_e_id_unico" UNIQUE("gabinete_id","id");--> statement-breakpoint
ALTER TABLE "acesso" ADD CONSTRAINT "acesso_utilizador_do_gabinete_fk" FOREIGN KEY ("gabinete_id","utilizador_id") REFERENCES "public"."utilizador"("gabinete_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acesso" ADD CONSTRAINT "acesso_empresa_do_gabinete_fk" FOREIGN KEY ("gabinete_id","empresa_id") REFERENCES "public"."empresa"("gabinete_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acesso" ADD CONSTRAINT "acesso_dado_por_do_gabinete_fk" FOREIGN KEY ("gabinete_id","dado_por") REFERENCES "public"."utilizador"("gabinete_id","id") ON DELETE no action ON UPDATE no action;