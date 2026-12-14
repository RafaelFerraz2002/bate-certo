#!/usr/bin/env bash
# Publica o status «Review do CodeRabbit» no commit atual de um PR (#158), pela regra do revisto.sh:
# success se o PR está revisto, pending se não (o merge fica bloqueado), error se não se conseguiu ver.
# Corre na Action «Review do CodeRabbit», sempre com o revisto.sh do main (nunca o do PR).
# Precisa de: GH_TOKEN (com statuses: write), REPO (dono/repositório), NN (o número do PR).
# DRY_RUN=1 mostra o status sem o publicar.
set -uo pipefail
CONTEXTO="Review do CodeRabbit"
: "${REPO:?falta REPO}" "${NN:?falta NN}"

# Três tentativas, com esperas, para as falhas passageiras da API.
tentar() {
  local ESPERA
  for ESPERA in 5 15 0; do
    "$@" && return 0
    sleep "$ESPERA"
  done
  return 1
}

publicar() { # estado, descrição, commit
  # O GitHub aceita até 140 caracteres; corta por caracteres, não por bytes (acentos).
  local DESCRICAO
  DESCRICAO=$(LC_ALL=C.UTF-8 bash -c 'printf %s "${1:0:140}"' _ "$2")
  echo "#$NN ${3:0:7}: $1 — $DESCRICAO"
  [ -n "${DRY_RUN:-}" ] && return 0
  tentar gh api -X POST "repos/$REPO/statuses/$3" -f state="$1" -f context="$CONTEXTO" \
    -f description="$DESCRICAO" >/dev/null
}

# Se a leitura do PR falhar de vez, publica error no commit atual (lido pelo git, com o token da
# Action), para não ficar nele um success antigo (por exemplo, depois de se apagar uma marca).
if ! PR=$(tentar gh api "repos/$REPO/pulls/$NN"); then
  AUTH=$(printf 'x-access-token:%s' "${GH_TOKEN:-}" | base64 -w0)
  HEAD=$(git -c http.extraheader="AUTHORIZATION: basic $AUTH" \
    ls-remote "https://github.com/$REPO" "refs/pull/$NN/head" | cut -f1)
  if [ -n "$HEAD" ]; then
    publicar error "Não se conseguiu ler o PR; volta a correr a Action." "$HEAD"
  else
    echo "::error::Não se conseguiu ler o PR #$NN nem o seu commit: o status antigo ficou. Volta a correr a Action."
  fi
  exit 1
fi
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
publicar "$ESTADO" "$DESCRICAO" "$HEAD"
