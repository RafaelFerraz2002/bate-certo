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
# O launchd não corre este ficheiro da worktree, mas uma cópia dele fora dela (LANCADOR): se a
# worktree desaparecer, a cópia recria-a. Cada corrida atualiza a cópia a partir do main, trocando-a
# por um ficheiro novo (mv), e o bash que está a correr continua a ler o antigo. Além disso, tudo está
# dentro de funções e a chamada e o `exit` ficam na mesma última linha: nada se acrescenta depois dela.

set -uo pipefail
ROTULO=pt.bate-certo.fila-coderabbit
INTERVALO=600 # segundos entre corridas (o launchd não lança outra enquanto esta não acabar)
# O estado desta fila fica num sítio fixo, que não depende do XDG_CACHE_HOME nem é limpo como cache.
PASTA="$HOME/Library/Application Support/bate-certo"
WT="$PASTA/fila-main"
PAUSA="$PASTA/fila-pausada"
LANCADOR="$PASTA/fila-agendada.sh"
REGISTOS="$HOME/Library/Logs/bate-certo"
REGISTO="$REGISTOS/fila-coderabbit.log"
MAX_REGISTO=1048576 # 1 MB; o anterior fica em .1
PLIST="$HOME/Library/LaunchAgents/$ROTULO.plist"
CAMINHO_FILA=.claude/skills/ticket-em-loop/fila-coderabbit.sh
CAMINHO_ESTE=.claude/skills/ticket-em-loop/fila-agendada.sh

xml() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' <<<"$1"; }
hora() { date -u +%H:%M; }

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

# A pasta do trinco da fila (fila-coderabbit.sh) depende do XDG_CACHE_HOME. O launchd recebe o valor
# de agora, para a fila agendada e a do loop usarem o mesmo trinco.
cache() { echo "${XDG_CACHE_HOME:-$HOME/.cache}"; }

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
    <string>$(xml "$LANCADOR")</string>
    <string>correr</string>
    <string>$(xml "$CLONE")</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$(xml "$(caminho)")</string>
    <key>XDG_CACHE_HOME</key><string>$(xml "$(cache)")</string>
    <key>BATE_CERTO_FILA_AGENDADA</key><string>1</string>
  </dict>
  <key>StartInterval</key><integer>$INTERVALO</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$(xml "$REGISTO")</string>
  <key>StandardErrorPath</key><string>$(xml "$REGISTO")</string>
</dict>
</plist>
EOF
}

# A worktree só conta se for mesmo uma worktree com a raiz em $WT. Uma pasta sem o seu .git, dentro
# de outro repositório, faria o git subir até esse repositório.
worktree_valida() {
  local RAIZ
  [ -e "$WT/.git" ] || return 1
  RAIZ=$(git -C "$WT" rev-parse --show-toplevel 2>/dev/null) || return 1
  [ "$(cd "$RAIZ" && pwd -P)" = "$(cd "$WT" && pwd -P)" ]
}

# O clone a que a worktree pertence (pode não ser o CLONE de agora, se se instalou de outro).
clone_da_worktree() {
  git -C "$WT" rev-parse --path-format=absolute --git-common-dir 2>/dev/null | sed 's#/\.git$##'
}

buscar_main() { git -C "$1" fetch -q origin main || { sleep 5 && git -C "$1" fetch -q origin main; }; }

# Põe a worktree no origin/main acabado de buscar. Recria-a se tiver desaparecido. Busca pelo clone
# a que a worktree pertence, que é o dono das referências que ela lê.
atualizar_worktree() {
  local CLONE=$1 ESTRAGADA
  if worktree_valida; then
    buscar_main "$WT" || return 2
    git -C "$WT" checkout -q --detach --force origin/main || return 2
    return 0
  fi
  if [ -e "$WT" ]; then
    # Não se apaga nada: põe-se de lado, com a data, e o dono decide.
    ESTRAGADA="$WT.estragada-$(date -u +%Y%m%d%H%M%S)"
    mv "$WT" "$ESTRAGADA" || return 2
    echo "$(hora) $WT não era uma worktree válida: ficou em $ESTRAGADA."
  fi
  mkdir -p "$PASTA"
  buscar_main "$CLONE" || return 2
  git -C "$CLONE" worktree prune
  git -C "$CLONE" worktree add -q --detach "$WT" origin/main || return 2
}

# Copia este script do main para o LANCADOR, se mudou. Um ficheiro novo e um mv: o bash que está a
# correr o LANCADOR antigo continua a ler o antigo.
atualizar_lancador() {
  [ -f "$WT/$CAMINHO_ESTE" ] || return 0 # o main deixou de o ter: fica a cópia que há
  cmp -s "$WT/$CAMINHO_ESTE" "$LANCADOR" && return 0
  cp "$WT/$CAMINHO_ESTE" "$LANCADOR.novo" && mv -f "$LANCADOR.novo" "$LANCADOR"
}

rodar_registo() {
  [ -f "$REGISTO" ] && [ "$(wc -c <"$REGISTO")" -gt "$MAX_REGISTO" ] || return 0
  mv -f "$REGISTO" "$REGISTO.1"
  # O launchd abriu o registo antes de lançar esta corrida: sem isto, ela escreveria no .1.
  [ "${BATE_CERTO_FILA_AGENDADA:-}" = 1 ] && exec >>"$REGISTO" 2>&1
  return 0
}

correr() {
  local CLONE=${1:?uso: fila-agendada.sh correr CLONE [--ver]}
  shift
  if [ -e "$PAUSA" ]; then
    echo "$(hora) fila agendada em pausa ($PAUSA); não faço nada."
    exit 0
  fi
  rodar_registo
  atualizar_worktree "$CLONE" || {
    echo "$(hora) não consegui atualizar a worktree do main ($WT)."
    exit 2
  }
  atualizar_lancador || echo "$(hora) não consegui atualizar $LANCADOR (continuo)."
  [ -f "$WT/$CAMINHO_FILA" ] || { echo "$(hora) o main não tem $CAMINHO_FILA."; exit 2; }
  cd "$WT" || exit 2
  # A fila confere a pausa outra vez antes de pedir: um `pausar` durante a espera pela vaga conta.
  export BATE_CERTO_FILA_PAUSA="$PAUSA"
  exec bash "$WT/$CAMINHO_FILA" "$@"
}

# Depois do bootout, o launchd pode demorar a largar o serviço; um bootstrap cedo demais falha (5).
ligar() {
  local DOMINIO T
  DOMINIO="gui/$(id -u)"
  launchctl bootout "$DOMINIO/$ROTULO" 2>/dev/null
  for T in 1 2 3 4 5 6 7 8 9 10; do
    launchctl print "$DOMINIO/$ROTULO" >/dev/null 2>&1 || break
    sleep 1
  done
  for T in 1 2 3; do
    launchctl bootstrap "$DOMINIO" "$PLIST" 2>/dev/null && return 0
    sleep 2
  done
  echo "O launchctl bootstrap falhou 3 vezes: a fila agendada ficou desligada."
  echo "Tenta outra vez daqui a pouco, ou vê: launchctl bootstrap $DOMINIO \"$PLIST\""
  return 1
}

instalar() {
  local CLONE
  [ "$(uname)" = Darwin ] || { echo "O instalar é só para o macOS (launchd)."; exit 1; }
  command -v gh >/dev/null || { echo "Falta o gh (brew install gh)."; exit 1; }
  # Como o launchd o vai correr: sem as variáveis do terminal (um GH_TOKEN só no perfil não chega lá).
  env -i HOME="$HOME" PATH="$(caminho)" gh auth status >/dev/null 2>&1 || {
    echo "O gh não tem sessão fora do terminal (um GH_TOKEN não chega ao launchd): corre gh auth login."
    exit 1
  }
  CLONE=$(clone_daqui) || exit 1
  atualizar_worktree "$CLONE" || { echo "Não consegui criar a worktree do main em $WT."; exit 2; }
  [ -f "$WT/$CAMINHO_ESTE" ] || {
    echo "O main ainda não tem $CAMINHO_ESTE: instala depois do merge do #168."
    exit 1
  }
  atualizar_lancador || { echo "Não consegui copiar o script para $LANCADOR."; exit 1; }
  mkdir -p "$REGISTOS" "$(dirname "$PLIST")"
  plist "$CLONE" >"$PLIST"
  plutil -lint "$PLIST" >/dev/null || exit 1
  ligar || exit 1
  echo "Fila agendada ligada: de $((INTERVALO / 60)) em $((INTERVALO / 60)) minutos, a partir de $WT."
  echo "Registo: $REGISTO"
}

remover() {
  local DONO_WT ERRO=0
  launchctl bootout "gui/$(id -u)/$ROTULO" 2>/dev/null
  rm -f "$PLIST" "$PAUSA" "$LANCADOR"
  if worktree_valida; then
    DONO_WT=$(clone_da_worktree)
    git -C "$DONO_WT" worktree remove --force "$WT" || ERRO=1
  elif [ -e "$WT" ]; then
    ERRO=1
  fi
  if [ "$ERRO" -eq 1 ]; then
    echo "Fila agendada desligada, mas não consegui remover a worktree $WT: apaga-a à mão."
    return 1
  fi
  echo "Fila agendada desligada e removida (o registo fica em $REGISTOS)."
}

estado() {
  if launchctl print "gui/$(id -u)/$ROTULO" >/dev/null 2>&1; then
    echo "Fila agendada: ligada$([ -e "$PAUSA" ] && echo ', em pausa')."
    [ -f "$LANCADOR" ] || echo "Atenção: falta $LANCADOR; corre o instalar outra vez."
  else
    echo "Fila agendada: desligada."
  fi
  if [ -f "$REGISTO" ]; then
    echo "Últimas linhas de $REGISTO:"
    tail -n 10 "$REGISTO"
  fi
  return 0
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
