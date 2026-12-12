#!/usr/bin/env bash
# Publica o status «Review do CodeRabbit» no commit atual de um PR (#158), pela regra do revisto.sh:
# success se o PR está revisto, pending se não (o merge fica bloqueado), error se não se conseguiu ver.
# Corre na Action «Review do CodeRabbit», sempre com o revisto.sh do main (nunca o do PR).
# Precisa de: GH_TOKEN (com statuses: write), REPO (dono/repositório), NN (o número do PR).
# DRY_RUN=1 mostra o status sem o publicar.
set -uo pipefail
CONTEXTO="Review do CodeRabbit"
: "${REPO:?falta REPO}" "${NN:?falta NN}"

PR=$(gh api "repos/$REPO/pulls/$NN") || exit 1
if [ "$(jq -r .state <<<"$PR")" != "open" ]; then
  echo "#$NN não está aberto: nada a fazer."
  exit 0
fi
HEAD=$(jq -r .head.sha <<<"$PR")
AUTOR=$(jq -r .user.login <<<"$PR")

if [ "$AUTOR" = "renovate[bot]" ]; then
  # ⚠️ O CodeRabbit não revê os PRs do Renovate; o CI e o job Dependências continuam obrigatórios.
  ESTADO=success
  DESCRICAO="Renovate: atualização de dependências, sem review do CodeRabbit"
else
  SAIDA=$(bash .claude/skills/ticket-em-loop/revisto.sh "$NN" "$HEAD" 2>&1)
  case $? in
    0) ESTADO=success ;;
    1) ESTADO=pending ;;
    *) ESTADO=error ;;
  esac
  echo "$SAIDA"
  DESCRICAO=$(head -1 <<<"$SAIDA")
  [ -n "$DESCRICAO" ] || DESCRICAO="O revisto.sh não respondeu."
fi
# O GitHub aceita até 140 caracteres na descrição.
DESCRICAO=$(cut -c1-140 <<<"$DESCRICAO")

echo "#$NN ${HEAD:0:7}: $ESTADO — $DESCRICAO"
[ -n "${DRY_RUN:-}" ] && exit 0
gh api -X POST "repos/$REPO/statuses/$HEAD" -f state="$ESTADO" -f context="$CONTEXTO" \
  -f description="$DESCRICAO" >/dev/null
