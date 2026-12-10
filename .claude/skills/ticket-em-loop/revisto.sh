#!/bin/bash
# O PR tem review do CodeRabbit sobre o commit atual? (CLAUDE.md, regra 9; skill ticket-em-loop)
# Uso: bash .claude/skills/ticket-em-loop/revisto.sh NN [COMMIT]    (corre dentro do repositório)
#   COMMIT (opcional, para testar): confere como se esse commit local fosse o commit atual do PR.
# Sai com 0 se tem, com 1 se não tem, com 2 se não conseguiu ver.
#
# Conta um review sobre o commit atual, ou sobre um commit anterior do PR quando, desde esse commit,
# o PR só recebeu merges do main SEM conflitos: cada commit novo do PR (pelo primeiro pai) é um merge
# cujo segundo pai está no main e cuja árvore é exatamente a que o git faz sozinho ao juntar os dois
# pais (decisão do dono, #119). Um merge com conflitos resolvidos à mão, ou qualquer outro commit,
# precisa de review novo.
set -uo pipefail
R=RafaelFerraz2002/bate-certo
NN=${1:?uso: revisto.sh NUMERO_DO_PR [COMMIT]}

# Uma referência só desta execução: a fila e o loop podem correr este script ao mesmo tempo no mesmo
# clone, e o FETCH_HEAD é partilhado.
REF="refs/revisto/pr-$NN-$$"
trap 'git update-ref -d "$REF" 2>/dev/null' EXIT
buscar() { git fetch -q origin "$@" || { sleep 5 && git fetch -q origin "$@"; }; }
buscar main || exit 2
buscar "+pull/$NN/head:$REF" || exit 2
HEAD_PR=$(git rev-parse --verify -q "${2:-$REF}^{commit}") || exit 2

# Os commits revistos: os reviews com corpo (as respostas nas conversas vêm com o corpo vazio e não
# contam) e o marcador do comentário de resumo, que fica também quando o review não encontra nada.
REVISTOS=$(
  {
    gh api "repos/$R/pulls/$NN/reviews" --paginate \
      --jq '.[]|select(.user.login=="coderabbitai[bot]" and (.body|length)>0)|.commit_id' &&
      gh api "repos/$R/issues/$NN/comments" --paginate \
        --jq '.[]|select(.user.login=="coderabbitai[bot]")|.body|capture("final_review_risk_coverage:(?<j>\\{[^}]*\\})")?|.j|fromjson|select(.kind=="reviewed")|.coveredCommitId'
  } | sort -u
) || exit 2

for C in $REVISTOS; do
  if [ "$C" = "$HEAD_PR" ]; then
    echo "#$NN revisto: review sobre o commit atual (${HEAD_PR:0:7})."
    exit 0
  fi
done

# Desde o commit revisto $1, o PR só recebeu merges do main sem conflitos?
so_entrou_o_main() {
  local C=$1 M ARVORE
  # Sem `grep -q`: com o pipefail, o git podia morrer por SIGPIPE antes do fim e dar falso "não".
  git rev-list --first-parent "$HEAD_PR" | grep -x "$C" >/dev/null || return 1
  for M in $(git rev-list --first-parent "$C..$HEAD_PR"); do
    set -- $(git rev-list --parents -n 1 "$M") # o commit e os pais
    [ $# -eq 3 ] || return 1
    git merge-base --is-ancestor "$3" origin/main || return 1
    ARVORE=$(git merge-tree --write-tree "$2" "$3" 2>/dev/null) || return 1 # sai com 1 se houver conflitos
    [ "$(echo "$ARVORE" | head -1)" = "$(git rev-parse "$M^{tree}")" ] || return 1
  done
}

ULTIMO=""
for C in $REVISTOS; do
  git merge-base --is-ancestor "$C" "$HEAD_PR" 2>/dev/null || continue
  if so_entrou_o_main "$C"; then
    echo "#$NN revisto: o review sobre ${C:0:7} conta para ${HEAD_PR:0:7} (depois só entrou o main, por merges sem conflitos)."
    exit 0
  fi
  if [ -z "$ULTIMO" ] || git merge-base --is-ancestor "$ULTIMO" "$C"; then ULTIMO=$C; fi
done
if [ -z "$ULTIMO" ]; then
  echo "#$NN sem review: o CodeRabbit ainda não reviu nenhum commit deste PR."
  exit 1
fi
echo "#$NN sem review: depois do último commit revisto (${ULTIMO:0:7}) há commits que não são só o main a entrar:"
git log --first-parent --format='  %h %s' "$ULTIMO..$HEAD_PR" | head -20
exit 1
