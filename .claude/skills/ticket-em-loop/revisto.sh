#!/bin/bash
# O PR tem review do CodeRabbit sobre o commit atual? (CLAUDE.md, regra 9; skill ticket-em-loop)
# Uso: bash .claude/skills/ticket-em-loop/revisto.sh NN    (corre dentro do repositório)
# Sai com 0 se tem, com 1 se não tem, com 2 se não conseguiu ver.
#
# Conta um review sobre o commit atual ou sobre um commit anterior do PR com o MESMO diff do PR:
# as linhas que o PR acrescenta e tira em relação ao main, sem contar os números das linhas. É o
# caso de um merge do main que não mexeu nas linhas do PR (decisão do dono, #119). Um commit que
# mude uma linha do PR, também ao resolver um conflito, precisa de review novo.
set -uo pipefail
R=RafaelFerraz2002/bate-certo
NN=${1:?uso: revisto.sh NUMERO_DO_PR}

git fetch -q origin main || exit 2
git fetch -q origin "pull/$NN/head" || exit 2
HEAD_PR=$(git rev-parse FETCH_HEAD) || exit 2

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

# O diff do PR num commit: do ponto onde se separou do main até ao commit, sem contexto, sem os
# números das linhas (@@) e sem os hashes dos ficheiros (index).
diff_do_pr() {
  git diff -U0 --binary --no-color --no-ext-diff --no-renames \
    "$(git merge-base "$1" origin/main)" "$1" | grep -v -e '^@@' -e '^index '
}

for C in $REVISTOS; do
  if [ "$C" = "$HEAD_PR" ]; then
    echo "#$NN revisto: review sobre o commit atual (${HEAD_PR:0:7})."
    exit 0
  fi
done

ATUAL=$(diff_do_pr "$HEAD_PR")
for C in $REVISTOS; do
  git merge-base --is-ancestor "$C" "$HEAD_PR" 2>/dev/null || continue
  if [ "$(diff_do_pr "$C")" = "$ATUAL" ]; then
    echo "#$NN revisto: o review sobre ${C:0:7} conta para ${HEAD_PR:0:7} (o diff do PR é o mesmo; só entrou o main)."
    exit 0
  fi
done

ULTIMO=""
for C in $REVISTOS; do
  git merge-base --is-ancestor "$C" "$HEAD_PR" 2>/dev/null || continue
  if [ -z "$ULTIMO" ] || git merge-base --is-ancestor "$ULTIMO" "$C"; then ULTIMO=$C; fi
done
if [ -z "$ULTIMO" ]; then
  echo "#$NN sem review: o CodeRabbit ainda não reviu nenhum commit deste PR."
  exit 1
fi
echo "#$NN sem review: o diff do PR mudou depois do último commit revisto (${ULTIMO:0:7}). Diferenças (< revisto, > atual):"
diff <(diff_do_pr "$ULTIMO") <(echo "$ATUAL") | head -40
exit 1
