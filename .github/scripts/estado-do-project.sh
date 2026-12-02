#!/usr/bin/env bash
# Copia o estado de cada issue no GitHub Project para uma etiqueta estado:* (só num sentido: o Project manda).
# Corre na Action «Estado do Project» (de hora a hora). Precisa de:
#   PROJECT_TOKEN  token com read:project (só para LER o Project; segredo PROJECT_SYNC_TOKEN)
#   GH_TOKEN       token para editar as etiquetas (o GITHUB_TOKEN da Action, com issues: write)
#   REPO           dono/repositório
# DRY_RUN=1 mostra as mudanças sem as fazer.
set -euo pipefail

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
# shellcheck disable=SC2016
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
