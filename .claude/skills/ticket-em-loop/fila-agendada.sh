#!/bin/bash
# Fila do CodeRabbit agendada no Mac (#168): o launchd corre a fila de 10 em 10 minutos, sem depender
# da sessão do loop. Usa o `gh` já autenticado no Mac; não há token nem segredo no GitHub.
#
# Uso (dentro do repositório, no Mac):
#   bash .claude/skills/ticket-em-loop/fila-agendada.sh instalar   cria e liga o LaunchAgent
#   bash .claude/skills/ticket-em-loop/fila-agendada.sh remover    desliga-o e apaga-o
#   bash .claude/skills/ticket-em-loop/fila-agendada.sh pausar     deixa-o ligado, mas sem pedir nada
#   bash .claude/skills/ticket-em-loop/fila-agendada.sh retomar    volta a pedir
#   bash .claude/skills/ticket-em-loop/fila-agendada.sh estado     diz se está ligado e mostra o registo
#   bash .claude/skills/ticket-em-loop/fila-agendada.sh imprimir   só mostra o plist (também fora do Mac)
#   bash .claude/skills/ticket-em-loop/fila-agendada.sh correr CLONE [--ver]   o que o launchd corre
#
# Corre sempre a fila e o `revisto.sh` do `origin/main`, numa worktree própria atualizada em cada
# corrida, e nunca os do branch aberto no clone: um PR não muda a regra que o avalia (como no #161).
# O trinco da fila impede duas filas ao mesmo tempo, por isso o loop pode continuar a lançá-la.
#
# Tudo está dentro de funções e a última linha chama-as e sai: o bash lê o ficheiro inteiro antes de
# correr, e o `correr` pode trocar este ficheiro ao atualizar a worktree.

set -uo pipefail
ROTULO=pt.bate-certo.fila-coderabbit
INTERVALO=600 # segundos entre corridas (o launchd não lança outra enquanto esta não acabar)
PASTA="${XDG_CACHE_HOME:-$HOME/.cache}/bate-certo"
WT="$PASTA/fila-main"
PAUSA="$PASTA/fila-pausada"
REGISTOS="$HOME/Library/Logs/bate-certo"
REGISTO="$REGISTOS/fila-coderabbit.log"
MAX_REGISTO=1048576 # 1 MB; o anterior fica em .1
PLIST="$HOME/Library/LaunchAgents/$ROTULO.plist"
CAMINHO_FILA=.claude/skills/ticket-em-loop/fila-coderabbit.sh
CAMINHO_ESTE=.claude/skills/ticket-em-loop/fila-agendada.sh

xml() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' <<<"$1"; }

clone_daqui() {
  git -C "$(cd "$(dirname "$0")" && pwd)" rev-parse --path-format=absolute --git-common-dir |
    sed 's#/\.git$##'
}

# O PATH do launchd é mínimo: junta as pastas do gh e do git que se usam agora.
caminho() {
  local P="" D GH GIT
  GH=$(command -v gh) && GH=$(dirname "$GH")
  GIT=$(command -v git) && GIT=$(dirname "$GIT")
  for D in "$GH" "$GIT" /opt/homebrew/bin /usr/local/bin /usr/bin /bin; do
    case "$D" in /*) ;; *) continue ;; esac # só caminhos absolutos (nunca "" nem ".")
    case ":$P:" in *":$D:"*) ;; *) P="${P:+$P:}$D" ;; esac
  done
  echo "$P"
}

plist() {
  local CLONE=$1
  cat <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$ROTULO</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$(xml "$WT/$CAMINHO_ESTE")</string>
    <string>correr</string>
    <string>$(xml "$CLONE")</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>$(xml "$(caminho)")</string></dict>
  <key>StartInterval</key><integer>$INTERVALO</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$(xml "$REGISTO")</string>
  <key>StandardErrorPath</key><string>$(xml "$REGISTO")</string>
</dict>
</plist>
EOF
}

# Põe a worktree no origin/main acabado de buscar. Recria-a se tiver desaparecido.
atualizar_worktree() {
  local CLONE=$1
  git -C "$CLONE" fetch -q origin main || { sleep 5 && git -C "$CLONE" fetch -q origin main; } || return 2
  if git -C "$WT" rev-parse --git-dir >/dev/null 2>&1; then
    git -C "$WT" checkout -q --detach --force origin/main || return 2
  else
    mkdir -p "$PASTA"
    git -C "$CLONE" worktree prune
    git -C "$CLONE" worktree add -q --detach "$WT" origin/main || return 2
  fi
}

correr() {
  local CLONE=${1:?uso: fila-agendada.sh correr CLONE [--ver]}
  shift
  if [ -e "$PAUSA" ]; then
    echo "$(date -u +%H:%M) fila agendada em pausa ($PAUSA); não faço nada."
    exit 0
  fi
  if [ -f "$REGISTO" ] && [ "$(wc -c <"$REGISTO")" -gt "$MAX_REGISTO" ]; then
    mv -f "$REGISTO" "$REGISTO.1"
  fi
  atualizar_worktree "$CLONE" || {
    echo "$(date -u +%H:%M) não consegui atualizar a worktree do main ($WT)."
    exit 2
  }
  cd "$WT" || exit 2
  exec bash "$WT/$CAMINHO_FILA" "$@"
}

instalar() {
  local CLONE
  [ "$(uname)" = Darwin ] || { echo "O instalar é só para o macOS (launchd)."; exit 1; }
  command -v gh >/dev/null || { echo "Falta o gh (brew install gh)."; exit 1; }
  gh auth status >/dev/null 2>&1 || { echo "O gh não tem sessão: corre gh auth login."; exit 1; }
  CLONE=$(clone_daqui) || exit 1
  atualizar_worktree "$CLONE" || { echo "Não consegui criar a worktree do main em $WT."; exit 2; }
  [ -f "$WT/$CAMINHO_ESTE" ] || {
    echo "O main ainda não tem $CAMINHO_ESTE: instala depois do merge do #168."
    exit 1
  }
  mkdir -p "$REGISTOS" "$(dirname "$PLIST")"
  plist "$CLONE" >"$PLIST"
  plutil -lint "$PLIST" >/dev/null || exit 1
  launchctl bootout "gui/$(id -u)/$ROTULO" 2>/dev/null
  launchctl bootstrap "gui/$(id -u)" "$PLIST" || exit 1
  echo "Fila agendada ligada: de $((INTERVALO / 60)) em $((INTERVALO / 60)) minutos, a partir de $WT."
  echo "Registo: $REGISTO"
}

remover() {
  local CLONE
  launchctl bootout "gui/$(id -u)/$ROTULO" 2>/dev/null
  rm -f "$PLIST" "$PAUSA"
  CLONE=$(clone_daqui) && git -C "$CLONE" worktree remove --force "$WT" 2>/dev/null
  echo "Fila agendada desligada e removida (o registo fica em $REGISTOS)."
}

estado() {
  if launchctl print "gui/$(id -u)/$ROTULO" >/dev/null 2>&1; then
    echo "Fila agendada: ligada$([ -e "$PAUSA" ] && echo ', em pausa')."
  else
    echo "Fila agendada: desligada."
  fi
  [ -f "$REGISTO" ] && { echo "Últimas linhas de $REGISTO:"; tail -n 10 "$REGISTO"; }
}

principal() {
  case "${1:-}" in
    instalar) instalar ;;
    remover) remover ;;
    pausar) mkdir -p "$PASTA" && touch "$PAUSA" && echo "Fila agendada em pausa." ;;
    retomar) rm -f "$PAUSA" && echo "Fila agendada retomada." ;;
    estado) estado ;;
    imprimir) plist "$(clone_daqui)" ;;
    correr) shift && correr "$@" ;;
    *) sed -n '5,12p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
  esac
}

principal "$@"; exit $?
