# Ficha do projeto — Bate Certo

Lida pelo painel do progresso e pelos loops. Uma linha por campo; muda-a o dono.

- fase: M1 Fundação
- loop: `/loop /ticket-em-loop` numa sessão própria; só tickets com a etiqueta `loop`; no máximo 3 PRs do loop à espera do dono; o merge é sempre do dono (`.claude/skills/ticket-em-loop/SKILL.md`)
- verificar: pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm verificar:dados-reais
- project: 4
- requisitos: Notion (IDs CB-, CT-, EF-, GL-, na secção Requisitos de cada ticket)
- revisores: CodeRabbit, /code-review (ADR-005)
- feito: merge do PR e a página do Manual da app no Notion; num ticket sem código que não muda o repositório, o acordo do dono e o comentário de fecho (CLAUDE.md, regra 6)
