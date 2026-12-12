#!/bin/bash
# Fila do CodeRabbit no GitHub (#119): espera que a vaga abra e pede logo o review do PR aberto mais
# antigo que precisa dele. Corre em segundo plano e sai depois de UM pedido aceite (ou sem nada para
# pedir). Só uma fila de cada vez neste computador: se já houver outra, sai logo.
# Uso (dentro do repositório): bash .claude/skills/ticket-em-loop/fila-coderabbit.sh
#   com --ver, só diz quando abre a vaga e qual é o próximo PR, sem pedir nada.
#
# O plano gratuito dá 1 review de PR por hora e esquece os pedidos feitos no limite. A vaga calcula-se
# pelos comentários do repositório: um pedido aceite ocupa-a 61 minutos; um aviso de limite do
# CodeRabbit (uma resposta «Review rate limited» ou o resumo com «Review limit reached») diz quando abre.
set -uo pipefail
R=RafaelFerraz2002/bate-certo
DONO=RafaelFerraz2002
AQUI=$(cd "$(dirname "$0")" && pwd)

hora() { date -u -r "$1" +%H:%M 2>/dev/null || date -u -d "@$1" +%H:%M; }

# Segundos UTC a partir dos quais a vaga está livre.
vaga_livre() {
  gh api "repos/$R/issues/comments?sort=updated&direction=desc&per_page=100" --jq '
    def t: fromdateiso8601;
    def segundos: [scan("([0-9]+) (second|minute|hour)")
      | (.[0]|tonumber) * (if .[1]=="second" then 1 elif .[1]=="minute" then 60 else 3600 end)]
      | add // 3600;
    [.[]|select(.user.login=="coderabbitai[bot]" and (.body|test("Review rate limited|Review limit reached")))] as $avisos
    | [ ( .[]
          | select(.user.login=="'"$DONO"'" and (.body|test("^\\s*@coderabbitai review\\s*$")))
          | . as $p | ($p.created_at|t) as $tp
          | select([$avisos[]|select(.issue_url==$p.issue_url
              and ((.updated_at|t) - $tp) >= 0 and ((.updated_at|t) - $tp) <= 600)] | length == 0)
          | $tp + 3660 ),
        ( $avisos[] | (.updated_at|t) + ((.body|capture("available in (?<x>[^.]*)\\.")?.x // "") | segundos) + 30 )
      ] | max // 0 | floor'
}

# O PR aberto mais antigo que precisa de review: não é rascunho nem do Renovate, não tem o CI
# vermelho (o job Dependências não conta) e o revisto.sh diz que não tem review. Sai com 2 se não
# conseguir ver um PR: nesse caso não se pede nada (um pedido mal dirigido gasta a vaga de uma hora).
proximo_pr() {
  local NN FALHAS LISTA ESTADO
  LISTA=$(gh pr list -R "$R" --state open -L 200 --json number,isDraft,author \
    --jq '[.[]|select(.isDraft|not)|select(.author.login|test("renovate")|not)|.number]|sort|.[]') || return 2
  for NN in $LISTA; do
    # O gh pr checks também sai com erro quando há verificações a correr: conta só a resposta.
    FALHAS=$(gh pr checks "$NN" -R "$R" --json name,bucket \
      --jq '[.[]|select(.bucket=="fail" and (.name|startswith("Depend")|not))]|length' 2>/dev/null)
    case "$FALHAS" in
      '' | *[!0-9]*) echo "Não consegui ler o CI do #$NN." >&2; return 2 ;;
    esac
    [ "$FALHAS" -gt 0 ] && continue
    bash "$AQUI/revisto.sh" "$NN" >/dev/null 2>&1
    ESTADO=$?
    [ "$ESTADO" -eq 2 ] && { echo "Não consegui ver os reviews do #$NN." >&2; return 2; }
    [ "$ESTADO" -eq 1 ] && { echo "$NN"; return 0; }
  done
  return 0
}

if [ "${1:-}" = "--ver" ]; then
  LIVRE=$(vaga_livre) || exit 2
  PROXIMO=$(proximo_pr) || exit 2
  echo "Vaga livre às $(hora "$LIVRE") UTC; próximo PR na fila: ${PROXIMO:+#}${PROXIMO:-nenhum}"
  exit 0
fi

# Trinco: um link simbólico cujo destino é o pid. Criá-lo é atómico e já nasce com o pid, por isso
# só uma fila passa daqui. Um trinco de uma fila que já morreu apaga-se e tenta-se uma vez outra vez.
# (Fica uma corrida improvável: duas filas a arrancar no mesmo instante sobre um trinco abandonado.
# No pior caso, a segunda faz um pedido que o CodeRabbit recusa: um custo pequeno, #119.)
TRINCO_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/bate-certo"
TRINCO="$TRINCO_DIR/fila-coderabbit.trinco"
mkdir -p "$TRINCO_DIR"
if ! ln -s "$$" "$TRINCO" 2>/dev/null; then
  DONO_DO_TRINCO=$(readlink "$TRINCO")
  if kill -0 "$DONO_DO_TRINCO" 2>/dev/null; then
    echo "Já há uma fila do CodeRabbit a correr (pid $DONO_DO_TRINCO); não faço nada."
    exit 0
  fi
  rm -f "$TRINCO"
  ln -s "$$" "$TRINCO" 2>/dev/null || { echo "Outra fila apanhou o trinco agora mesmo; não faço nada."; exit 0; }
fi
trap '[ "$(readlink "$TRINCO")" = "$$" ] && rm -f "$TRINCO"' EXIT

for TENTATIVA in 1 2 3; do
  while :; do
    LIVRE=$(vaga_livre) || { echo "Não consegui ler os comentários do repositório."; exit 2; }
    AGORA=$(date -u +%s)
    [ "$AGORA" -ge "$LIVRE" ] && break
    echo "$(hora "$AGORA") vaga ocupada até às $(hora "$LIVRE") UTC; espero."
    ESPERA=$((LIVRE - AGORA))
    [ "$ESPERA" -gt 300 ] && ESPERA=300 # volta a ver de 5 em 5 minutos: outra sessão pode ter pedido
    sleep "$ESPERA"
  done

  NN=$(proximo_pr) || exit 2
  if [ -z "$NN" ]; then
    echo "$(hora "$(date -u +%s)") nenhum PR aberto precisa de review do CodeRabbit."
    exit 0
  fi
  # A fila agendada (fila-agendada.sh) passa o ficheiro de pausa: um `pausar` durante a espera conta.
  if [ -n "${BATE_CERTO_FILA_PAUSA:-}" ] && [ -e "$BATE_CERTO_FILA_PAUSA" ]; then
    echo "$(hora "$(date -u +%s)") fila agendada posta em pausa durante a espera; não peço nada."
    exit 0
  fi
  PEDIDO=$(date -u +%s)
  gh pr comment "$NN" -R "$R" --body "@coderabbitai review" >/dev/null || exit 2
  echo "$(hora "$PEDIDO") pedido o review do #$NN."

  # Aceite se, em 5 minutos, o CodeRabbit não responder com um aviso de limite. Uma leitura falhada
  # não conta como "sem aviso": se nenhuma das 5 der resposta, sai sem saber (e sem pedir outra vez).
  RECUSADO=0
  LIDAS=0
  for _ in 1 2 3 4 5; do
    sleep 60
    RESPOSTA=$(gh api "repos/$R/issues/$NN/comments" --paginate --jq "[.[]|select(.user.login==\"coderabbitai[bot]\"
      and (.body|test(\"Review rate limited|Review limit reached\"))
      and (.updated_at|fromdateiso8601) >= $PEDIDO)]|length") || continue
    LIDAS=$((LIDAS + 1))
    RECUSADO=$(echo "$RESPOSTA" | awk '{s+=$1} END {print s+0}') # uma linha por página
    [ "$RECUSADO" -gt 0 ] && break
  done
  if [ "$LIDAS" -eq 0 ]; then
    echo "Pedi o review do #$NN, mas não consegui ver se foi aceite. Não peço outra vez: vê o PR."
    exit 2
  fi
  if [ "$RECUSADO" -eq 0 ]; then
    echo "$(hora "$(date -u +%s)") pedido do #$NN aceite: o review chega em geral dentro de 15 minutos. Próxima vaga às $(hora $((PEDIDO + 3660))) UTC."
    exit 0
  fi
  echo "$(hora "$(date -u +%s)") o CodeRabbit recusou o pedido do #$NN (limite); volto a esperar pela vaga (tentativa $TENTATIVA de 3)."
done
echo "Três pedidos recusados seguidos: a vaga não está a abrir como previsto. Vê o painel do CodeRabbit."
exit 1
