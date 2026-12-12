#!/usr/bin/env bash
# Copia o estado de cada issue no GitHub Project para uma etiqueta estado:* (só num sentido: o Project manda).
# Nos issues fechados, tira as etiquetas estado:* e a-seguir: um ticket fechado não está em nenhum
# desses estados (#125).
# Corre na Action «Estado do Project» (de hora a hora). Precisa de:
#   PROJECT_TOKEN  token com read:project (só para LER o Project; segredo PROJECT_SYNC_TOKEN)
#   GH_TOKEN       token para editar as etiquetas (o GITHUB_TOKEN da Action, com issues: write)
#   REPO           dono/repositório
# DRY_RUN=1 mostra as mudanças sem as fazer.
set -euo pipefail

# Os issues fechados com estado:* ou a-seguir perdem-nas. Não precisa do Project, por isso corre
# antes de se ver se há token para o ler.
limpar_fechados() {
  local lista nr etiquetas e mudados=0
  lista=$(gh api --paginate "repos/$REPO/issues?state=closed&per_page=100" \
    --jq '.[] | select(.pull_request | not)
      | [.labels[].name | select(startswith("estado:") or . == "a-seguir")] as $e
      | select($e | length > 0) | "\(.number)\t\($e | join("\u001f"))"')
  while IFS=$'\t' read -r nr etiquetas; do
    [ -z "$nr" ] && continue
    mudados=$((mudados + 1))
    IFS=$'\x1f' read -r -a tirar <<< "$etiquetas"
    echo "#$nr: fechado → tira ${tirar[*]}"
    if [ -z "${DRY_RUN:-}" ]; then
      for e in "${tirar[@]}"; do
        gh api -X DELETE "repos/$REPO/issues/$nr/labels/$(jq -rn --arg n "$e" '$n | @uri')" >/dev/null
      done
    fi
  done <<< "$lista"
  echo "Issues fechados limpos: $mudados"
}
limpar_fechados

if [ -z "${PROJECT_TOKEN:-}" ]; then
  echo "::warning::Sem PROJECT_SYNC_TOKEN: o estado do Project não foi copiado."
  exit 0
fi
project=$( { sed -n "s/^- project: *//p" .claude/projeto.md 2>/dev/null || true; } | head -1)
if [ -z "$project" ]; then
  echo "::warning::A ficha .claude/projeto.md não diz o número do Project: nada copiado."
  exit 0
fi
owner=${REPO%%/*}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# estado no Project → etiqueta
etiqueta() {
  case "$1" in
    Backlog) echo "estado:backlog" ;;
    Pronto) echo "estado:pronto" ;;
    "Em curso") echo "estado:em-curso" ;;
    "Em revisão") echo "estado:em-revisao" ;;
    *) echo "" ;;
  esac
}

# O Project inteiro, página a página, direto pela GraphQL (o «gh project» tenta adivinhar o tipo de
# dono e falha com tokens só de leitura). Se vier incompleto, para antes de mexer em etiquetas.
# shellcheck disable=SC2016 # $login, $number e $endCursor são variáveis da GraphQL: ficam literais.
q='query($login: String!, $number: Int!, $endCursor: String) {
  user(login: $login) { projectV2(number: $number) { items(first: 100, after: $endCursor) {
    totalCount
    pageInfo { hasNextPage endCursor }
    nodes {
      status: fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
      content { ... on Issue { number repository { nameWithOwner } } }
    }
  } } }
}'
GH_TOKEN="$PROJECT_TOKEN" gh api graphql --paginate -f query="$q" -F login="$owner" -F number="$project" \
  --jq '.data.user.projectV2.items | .totalCount as $t | .nodes[]
    | "\($t)\t\(.content.repository.nameWithOwner // "-")\t\(.content.number // "-")\t\(.status.name // "")"' \
  > "$tmp/project-todos.tsv"
obtidos=$(wc -l < "$tmp/project-todos.tsv" | tr -d ' ')
total=$(head -1 "$tmp/project-todos.tsv" | cut -f1)
if [ "$obtidos" -lt "${total:-0}" ]; then
  echo "::error::O Project veio incompleto ($obtidos de $total itens): nada alterado."
  exit 1
fi
awk -F'\t' -v repo="$REPO" '$2 == repo { print $3 "\t" $4 }' "$tmp/project-todos.tsv" > "$tmp/project.tsv"
# Todos os issues abertos, página a página (a API de issues também devolve PRs: ficam de fora).
gh api --paginate "repos/$REPO/issues?state=open&per_page=100" \
  --jq '.[] | select(.pull_request | not)
    | "\(.number)\t\([.labels[].name | select(startswith("estado:"))] | join("\u001f"))"' > "$tmp/issues.tsv"

for e in estado:backlog estado:pronto estado:em-curso estado:em-revisao; do
  if [ -z "${DRY_RUN:-}" ]; then
    gh label create "$e" -R "$REPO" --color c5def5 --force \
      --description "Copiado do GitHub Project de hora a hora; não editar à mão" >/dev/null
  fi
done

mudancas=0
while IFS=$'\t' read -r nr atuais; do
  estado=$(awk -F'\t' -v n="$nr" '$1 == n { print $2 }' "$tmp/project.tsv" | head -1)
  quer=$(etiqueta "$estado")
  tirar=()
  IFS=$'\x1f' read -r -a lista <<< "$atuais"
  for a in ${lista[@]+"${lista[@]}"}; do [ -n "$a" ] && [ "$a" != "$quer" ] && tirar+=("$a"); done
  por=""
  if [ -n "$quer" ] && [[ $'\x1f'"$atuais"$'\x1f' != *$'\x1f'"$quer"$'\x1f'* ]]; then por="$quer"; fi
  [ -z "$por" ] && [ ${#tirar[@]} -eq 0 ] && continue
  mudancas=$((mudancas + 1))
  echo "#$nr: ${estado:-(fora do Project)} → ${por:+põe $por}${por:+ }${tirar[*]:+tira ${tirar[*]}}"
  if [ -z "${DRY_RUN:-}" ]; then
    # API REST em vez de «gh issue edit»: os nomes vão tal como são (o gh lê-os como CSV).
    if [ -n "$por" ]; then
      gh api -X POST "repos/$REPO/issues/$nr/labels" -f "labels[]=$por" >/dev/null
    fi
    for t in ${tirar[@]+"${tirar[@]}"}; do
      gh api -X DELETE "repos/$REPO/issues/$nr/labels/$(jq -rn --arg n "$t" '$n | @uri')" >/dev/null
    done
  fi
done < "$tmp/issues.tsv"
echo "Issues mudados: $mudancas"

# O token expira (validade de 1 ano): a 30 dias do fim, a execução fica vermelha e o painel avisa.
# O GitHub diz a data no cabeçalho github-authentication-token-expiration; sem ele, não expira.
expira=$(GH_TOKEN="$PROJECT_TOKEN" gh api -i user 2>/dev/null \
  | awk -F': ' 'tolower($1) == "github-authentication-token-expiration" { sub(/\r$/, "", $2); print $2 }')
if [ -n "$expira" ]; then
  dias=$(jq -rn --arg d "$expira" '($d | sub(" UTC$"; "Z") | sub(" "; "T") | fromdateiso8601) - now | ./86400 | floor')
  if [ "$dias" -lt 30 ]; then
    echo "::error::O token PROJECT_SYNC_TOKEN expira daqui a $dias dias ($expira): cria um novo e guarda-o nos três repositórios."
    exit 1
  fi
  echo "Token válido por mais $dias dias."
fi
