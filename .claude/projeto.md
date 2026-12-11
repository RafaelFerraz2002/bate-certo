# Ficha do projeto — Bate Certo

Lida pelo painel do progresso e pelos loops. Uma linha por campo; muda-a o dono.

- fase: M1 Fundação (comigo: #48, #49, login) e M2 extratos bancários (lógica pura, no loop)
- loop: `/loop /ticket-em-loop` numa sessão aberta na cópia `bate-certo-loop`; só tickets com a etiqueta `loop`; o merge é sempre do dono (`.claude/skills/ticket-em-loop/SKILL.md`)
- teto: 6
- paralelo: 1
- lote: 3 (o máximo de tickets da mesma área que um agente faz num só PR, com um review do CodeRabbit para todos; com `lote: 1`, um ticket por PR; regras no passo 3 da skill `ticket-em-loop`)
- modelo: opus
- verificar: pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm verificar:dados-reais
- project: 4
- requisitos: Notion (IDs CB-, CT-, EF-, GL-, na secção Requisitos de cada ticket)
- revisores: CodeRabbit, /code-review (ADR-005)
- feito: merge do PR e a página do Manual da app no Notion; num ticket sem código que não muda o repositório, o acordo do dono e o comentário de fecho (CLAUDE.md, regra 6)
