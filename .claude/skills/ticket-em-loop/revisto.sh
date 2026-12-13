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
#
# Conta também uma correção pequena revista pela CLI do CodeRabbit (decisão do dono, #131): o PR tem
# um review do GitHub sobre um commit anterior; depois dele, os commits que não são merges do main
# sem conflitos somam no máximo LIMITE_CLI linhas (acrescentadas mais retiradas); e o último desses
# commits tem a marca `<!-- revisto-cli: SHA -->` num comentário do dono, publicada depois de a CLI
# rever a correção sem achados por tratar. Depois da marca, só podem entrar merges do main sem
# conflitos. O PR tem assim sempre pelo menos um review completo no GitHub.
# Com a CLI sem quota, a correção pode ser revista pela /code-review do Claude, com a marca
# `<!-- revisto-claude: SHA -->` e as mesmas regras (decisão do dono, #142).
#   REVISTO_ENSAIO_COMENTARIOS (opcional, para testar): um ficheiro JSON com os comentários do PR,
#   na forma da API (`[{"user":{"login":…},"body":…}]`), em vez dos do GitHub.
set -uo pipefail
LIMITE_CLI=100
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

# O commit $1 é um merge do main sem conflitos?
merge_do_main_limpo() {
  local M=$1 ARVORE
  set -- $(git rev-list --parents -n 1 "$M") # o commit e os pais
  [ $# -eq 3 ] || return 1
  git merge-base --is-ancestor "$3" origin/main || return 1
  ARVORE=$(git merge-tree --write-tree "$2" "$3" 2>/dev/null) || return 1 # sai com 1 se houver conflitos
  [ "$(echo "$ARVORE" | head -1)" = "$(git rev-parse "$M^{tree}")" ]
}

# O commit $1 está no caminho do PR (pelo primeiro pai) até $2?
no_caminho() {
  # Sem `grep -q`: com o pipefail, o git podia morrer por SIGPIPE antes do fim e dar falso "não".
  git rev-list --first-parent "$2" | grep -x "$1" >/dev/null
}

# Desde o commit revisto $1, o PR só recebeu merges do main sem conflitos? ($2: até onde; por omissão
# o commit atual do PR)
so_entrou_o_main() {
  local C=$1 ATE=${2:-$HEAD_PR} M
  no_caminho "$C" "$ATE" || return 1
  for M in $(git rev-list --first-parent "$C..$ATE"); do
    merge_do_main_limpo "$M" || return 1
  done
}

# Linhas mudadas (acrescentadas mais retiradas) de $1 a $2, sem contar os merges do main sem
# conflitos. Escreve o número. Sai com 1 se houver outro merge pelo meio e com 2 se o git não
# conseguir ler os commits (nunca uma soma parcial). Um ficheiro binário conta como LIMITE_CLI+1
# linhas (não se mede, por isso precisa de review no GitHub).
linhas_da_correcao() {
  local C=$1 X=$2 M N=0 A D COMMITS PAIS NUMSTAT
  COMMITS=$(git rev-list --first-parent "$C..$X") || return 2
  for M in $COMMITS; do
    PAIS=$(git rev-list --parents -n 1 "$M") || return 2
    if [ "$(echo "$PAIS" | wc -w)" -gt 2 ]; then
      merge_do_main_limpo "$M" || return 1
      continue
    fi
    NUMSTAT=$(git diff --numstat "$M^" "$M") || return 2
    while read -r A D _; do
      [ -n "$A" ] || continue
      if [ "$A" = "-" ] || [ "$D" = "-" ]; then N=$((N + LIMITE_CLI + 1)); else N=$((N + A + D)); fi
    done <<<"$NUMSTAT"
  done
  echo "$N"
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

# Uma correção pequena revista pela CLI (#131) ou pelo Claude (#142), depois do review do GitHub sobre
# $ULTIMO? As marcas só contam nos comentários do dono: «cli SHA» ou «claude SHA», uma por linha.
FILTRO_MARCAS='.[]|select(.user.login=="RafaelFerraz2002")|.body
  |capture("<!-- revisto-(?<t>cli|claude): (?<s>[0-9a-f]{40}) -->")?|"\(.t) \(.s)"'
if [ -n "${REVISTO_ENSAIO_COMENTARIOS:-}" ]; then
  MARCAS=$(jq -r "$FILTRO_MARCAS" "$REVISTO_ENSAIO_COMENTARIOS" | sort -u) || exit 2
else
  MARCAS=$(gh api "repos/$R/issues/$NN/comments" --paginate --jq "$FILTRO_MARCAS" | sort -u) || exit 2
fi
while read -r TIPO X; do
  [ -n "$X" ] || continue
  if [ "$TIPO" = "cli" ]; then QUEM="da CLI"; POR="pela CLI"; else QUEM="do Claude"; POR="pelo Claude"; fi
  git rev-parse --verify -q "$X^{commit}" >/dev/null || continue
  [ "$X" = "$ULTIMO" ] && continue
  # Depois da marca só entraram merges do main sem conflitos, e o review do GitHub vem antes dela.
  no_caminho "$X" "$HEAD_PR" || continue
  if ! so_entrou_o_main "$X"; then
    echo "#$NN: a marca $QUEM em ${X:0:7} não conta: depois dela há commits que não são merges do main sem conflitos."
    continue
  fi
  no_caminho "$ULTIMO" "$X" || continue
  LINHAS=$(linhas_da_correcao "$ULTIMO" "$X")
  case $? in
    0) ;;
    1)
      echo "#$NN: a marca $QUEM em ${X:0:7} não conta: entre ${ULTIMO:0:7} e ela há um merge que não é do main sem conflitos."
      continue
      ;;
    *) exit 2 ;;
  esac
  if [ "$LINHAS" -le "$LIMITE_CLI" ]; then
    echo "#$NN revisto: review do GitHub sobre ${ULTIMO:0:7} e a correção seguinte ($LINHAS linhas) revista $POR em ${X:0:7}."
    exit 0
  fi
  echo "#$NN: a correção revista $POR em ${X:0:7} tem $LINHAS linhas (máximo $LIMITE_CLI): precisa de review no GitHub."
done <<<"$MARCAS"
echo "#$NN sem review: depois do último commit revisto (${ULTIMO:0:7}) há commits que não são só o main a entrar:"
git log --first-parent --format='  %h %s' "$ULTIMO..$HEAD_PR" | head -20
exit 1
