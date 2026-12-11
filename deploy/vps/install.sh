#!/usr/bin/env bash
# PatinPlanner: Docker app on loopback:8189, host Nginx and renewable HTTPS.
set -Eeuo pipefail
umask 022

DOMAIN=patinplanner.duckdns.org
APP_PORT=8189
HTTPS_PORT=443
INSTALL_DIR=/opt/patinplanner
CONTACT_EMAIL=
TIMEZONE=America/Sao_Paulo
SOURCE_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)

say() { printf '\n[PatinPlanner] %s\n' "$*"; }
die() { printf '\nERRO: %s\n' "$*" >&2; exit 1; }
usage() {
  cat <<'HELP'
Uso: sudo bash deploy/vps/install.sh [opcoes]
  --domain NOME        Dominio (padrao: patinplanner.duckdns.org)
  --app-port PORTA     Porta interna Docker/Nginx (padrao: 8189)
  --https-port PORTA   Porta HTTPS publica (padrao: 443)
  --install-dir PASTA  Destino (padrao: /opt/patinplanner)
  --email EMAIL       Contato opcional para o Let's Encrypt
  --timezone ZONA     Fuso do servidor (padrao: America/Sao_Paulo)
  --help              Mostrar esta ajuda

Requer Ubuntu/Debian com systemd e acesso publico a 80 e a porta HTTPS.
O instalador instala Docker/Compose, Nginx e Certbot quando necessario.
O Nginx do host pode atender outros sites; apenas o site PatinPlanner e gerenciado.
HELP
}

while (($#)); do
  case "$1" in
    --help|-h) usage; exit 0 ;;
    --domain|--app-port|--https-port|--install-dir|--email|--timezone)
      (($# >= 2)) || die "Falta o valor de $1."
      case "$1" in
        --domain) DOMAIN=$2 ;;
        --app-port) APP_PORT=$2 ;;
        --https-port) HTTPS_PORT=$2 ;;
        --install-dir) INSTALL_DIR=$2 ;;
        --email) CONTACT_EMAIL=$2 ;;
        --timezone) TIMEZONE=$2 ;;
      esac
      shift 2 ;;
    *) die "Opcao desconhecida: $1 (use --help)." ;;
  esac
done

[[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ && "$DOMAIN" == *.* && "$DOMAIN" != *..* ]] || die 'Dominio invalido; use apenas o nome, sem https:// ou porta.'
for port in "$APP_PORT" "$HTTPS_PORT"; do
  [[ "$port" =~ ^[1-9][0-9]{0,4}$ ]] && ((10#$port <= 65535)) || die 'Porta invalida.'
done
[[ "$APP_PORT" != "$HTTPS_PORT" && "$APP_PORT" != 80 && "$HTTPS_PORT" != 80 ]] || die 'As portas da aplicacao, HTTPS e HTTP/80 devem ser diferentes.'
[[ "$INSTALL_DIR" =~ ^/[a-zA-Z0-9_./-]+$ && "$INSTALL_DIR" != / && "$INSTALL_DIR" != *..* ]] || die 'Use um caminho absoluto simples para --install-dir.'
[[ "$TIMEZONE" =~ ^[a-zA-Z0-9_+/-]+$ && "$TIMEZONE" != *..* && -f "/usr/share/zoneinfo/$TIMEZONE" ]] || die 'Fuso horario invalido.'
[[ -z "$CONTACT_EMAIL" || "$CONTACT_EMAIL" =~ ^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$ ]] || die 'E-mail invalido.'
((EUID == 0)) || die 'Execute com sudo ou como root.'
[[ -f /etc/os-release ]] || die 'Sistema operacional nao identificado.'
# shellcheck source=/dev/null
source /etc/os-release
[[ "$ID" == ubuntu || "$ID" == debian ]] || die 'Este instalador suporta Ubuntu e Debian.'
[[ -d /run/systemd/system ]] || die 'Este instalador precisa de uma VPS com systemd.'
[[ -f "$SOURCE_DIR/Dockerfile" && -f "$SOURCE_DIR/compose.patinplanner.yaml" ]] || die 'Extraia o pacote completo antes de executar o instalador.'
if [[ -f "$SOURCE_DIR/SHA256SUMS" ]]; then
  (cd "$SOURCE_DIR" && sha256sum --check --quiet SHA256SUMS) || die 'A verificacao do pacote falhou. Extraia novamente o arquivo original.'
fi

PUBLIC_HOST=$DOMAIN
[[ "$HTTPS_PORT" == 443 ]] || PUBLIC_HOST="$DOMAIN:$HTTPS_PORT"
ORIGIN="https://$PUBLIC_HOST"
NGINX_SITE=/etc/nginx/sites-available/patinplanner.conf
NGINX_LINK=/etc/nginx/sites-enabled/patinplanner.conf

say "Instalando em $INSTALL_DIR; acesso $ORIGIN; aplicacao interna 127.0.0.1:$APP_PORT."
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl openssl iproute2 rsync
command -v docker >/dev/null || {
  say 'Instalando Docker a partir do repositorio oficial.'
  install -m 0755 -d /etc/apt/keyrings
  curl --fail --silent --show-error --location "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  codename=${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}
  [[ -n "$codename" ]] || die 'Distribuicao sem VERSION_CODENAME.'
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' \
    "$(dpkg --print-architecture)" "$ID" "$codename" > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
}
if ! docker compose version >/dev/null 2>&1; then
  apt-get install -y docker-compose-plugin || die 'Instale o plugin Docker Compose v2 e execute novamente.'
fi
systemctl enable --now docker
docker info >/dev/null

# Do not attempt to replace a containerized reverse proxy on an existing VPS.
for port in 80 "$HTTPS_PORT"; do
  listeners=$(ss -H -ltnp "sport = :$port")
  if [[ -n "$listeners" && "$listeners" != *'"nginx"'* ]]; then
    die "A porta $port esta ocupada por outro servico (possivelmente Nginx Proxy Manager). Use o proxy existente; consulte deploy/vps/README.pt-BR.md. Nenhum proxy foi parado."
  fi
done
apt-get install -y nginx certbot
nginx -t
if [[ -e "$NGINX_SITE" ]] && ! grep -q '^# Managed by the PatinPlanner VPS installer\.' "$NGINX_SITE"; then
  die "O arquivo $NGINX_SITE ja existe e nao pertence a este instalador."
fi
nginx_config=$(nginx -T 2>&1)
if [[ ! -e "$NGINX_SITE" ]] && grep -Fq "server_name $DOMAIN;" <<< "$nginx_config"; then
  die "O dominio $DOMAIN ja tem configuracao Nginx. Consulte o modo com proxy existente no README."
fi
[[ ! -e "$NGINX_LINK" && ! -L "$NGINX_LINK" ]] || [[ "$(readlink -f "$NGINX_LINK")" == "$NGINX_SITE" ]] || die "O link $NGINX_LINK aponta para outro site."

if [[ -d "$INSTALL_DIR" && "$SOURCE_DIR" != "$(realpath "$INSTALL_DIR")" && ! -f "$INSTALL_DIR/.patinplanner-managed" ]]; then
  [[ -z "$(ls -A "$INSTALL_DIR")" ]] || die "$INSTALL_DIR ja tem arquivos e nao foi criado por este instalador. Escolha outra pasta com --install-dir."
fi
install -d -m 0755 "$INSTALL_DIR"
if [[ "$SOURCE_DIR" != "$(realpath "$INSTALL_DIR")" ]]; then
  # Only application sources; no development data, .env, Git credentials or node_modules.
  sources=(Dockerfile .dockerignore .npmrc package.json package-lock.json vite.config.ts entrypoint.sh setup.js LICENSE CHANGELOG.md install-patinplanner.sh compose.patinplanner.yaml public server scripts/build scripts/build-third-party-notices.mjs scripts/check-runtime-deps.mjs deploy/vps)
  (cd "$SOURCE_DIR" && rsync -aR -- "${sources[@]}" "$INSTALL_DIR/")
fi
touch "$INSTALL_DIR/.patinplanner-managed"
install -d -m 0755 "$INSTALL_DIR/storage/data" "$INSTALL_DIR/storage/backups" "$INSTALL_DIR/storage/modules" "$INSTALL_DIR/storage/documents"

# Keep application secrets under storage/data/.secrets; never rotate them on updates.
ENV_FILE="$INSTALL_DIR/.env.patinplanner"
[[ ! -f "$ENV_FILE" ]] || cp -p -- "$ENV_FILE" "$ENV_FILE.previous"
cat > "$ENV_FILE" <<ENV
PATINPLANNER_APP_PORT=$APP_PORT
PATINPLANNER_ORIGIN=$ORIGIN
PATINPLANNER_TIMEZONE=$TIMEZONE
APP_BUILD_REVISION=vps-$(date -u +%Y%m%d%H%M%S)
ENV
chmod 600 "$ENV_FILE"
compose() { docker compose --project-directory "$INSTALL_DIR" --env-file "$ENV_FILE" -f "$INSTALL_DIR/compose.patinplanner.yaml" "$@"; }

say 'Construindo a sua versao do PatinPlanner (pode levar alguns minutos).'
compose config --quiet
compose build --pull app
compose up -d --wait --wait-timeout 180 app
curl --fail --silent --show-error "http://127.0.0.1:$APP_PORT/health" >/dev/null

render() {
  sed -e "s|@@DOMAIN@@|$DOMAIN|g" -e "s|@@PUBLIC_HOST@@|$PUBLIC_HOST|g" \
    -e "s|@@APP_PORT@@|$APP_PORT|g" -e "s|@@HTTPS_PORT@@|$HTTPS_PORT|g" "$1"
}
apply_site() {
  local previous
  previous=$(mktemp)
  local existed=false
  if [[ -f "$NGINX_SITE" ]]; then cp -p -- "$NGINX_SITE" "$previous"; existed=true; fi
  render "$1" > "$NGINX_SITE"
  ln -sfn -- "$NGINX_SITE" "$NGINX_LINK"
  if ! nginx -t; then
    if "$existed"; then cp -p -- "$previous" "$NGINX_SITE"; else rm -f -- "$NGINX_LINK" "$NGINX_SITE"; fi
    rm -f -- "$previous"
    die 'A configuracao Nginx foi rejeitada; a configuracao anterior foi restaurada.'
  fi
  rm -f -- "$previous"
  systemctl enable --now nginx
  systemctl reload nginx
}

install -d -m 0755 /var/www/patinplanner-acme
if [[ -s "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" && -s "/etc/letsencrypt/live/$DOMAIN/privkey.pem" ]]; then
  apply_site "$INSTALL_DIR/deploy/vps/nginx-https.conf.template"
else
  apply_site "$INSTALL_DIR/deploy/vps/nginx-http.conf.template"
fi
say 'Emitindo ou verificando o certificado HTTPS. A porta 80 precisa estar acessivel pela internet.'
cert_args=(certonly --non-interactive --agree-tos --webroot -w /var/www/patinplanner-acme --cert-name "$DOMAIN" -d "$DOMAIN" --keep-until-expiring)
if [[ -n "$CONTACT_EMAIL" ]]; then cert_args+=(--email "$CONTACT_EMAIL"); else cert_args+=(--register-unsafely-without-email); fi
certbot "${cert_args[@]}" || die 'O certificado nao foi emitido. Confira DNS (A e AAAA), firewall da VPS/provedor e porta 80. Corrija e execute novamente; os dados foram preservados.'
apply_site "$INSTALL_DIR/deploy/vps/nginx-https.conf.template"

install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/patinplanner-nginx <<'HOOK'
#!/bin/sh
set -e
nginx -t
systemctl reload nginx
HOOK
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/patinplanner-nginx
systemctl enable --now certbot.timer

say 'Verificando HTTPS, manifest e service worker pelo Nginx local.'
curl --fail --silent --show-error --resolve "$DOMAIN:$HTTPS_PORT:127.0.0.1" "$ORIGIN/health" >/dev/null
curl --fail --silent --show-error --resolve "$DOMAIN:$HTTPS_PORT:127.0.0.1" "$ORIGIN/manifest.webmanifest" >/dev/null
curl --fail --silent --show-error --resolve "$DOMAIN:$HTTPS_PORT:127.0.0.1" "$ORIGIN/sw.js" >/dev/null
say "Instalacao concluida: $ORIGIN"
cat <<INFO

1. Abra o endereco e crie sua conta.
2. No iPhone (iOS 16.4+), abra no Safari > Compartilhar > Adicionar a Tela de Inicio.
3. Abra PatinPlanner pelo icone > Configuracoes > Notificacoes.
4. Ative "Ativar neste dispositivo", permita e toque em "Enviar notificacao de teste".
5. Crie um lembrete para os proximos minutos e confirme a notificacao com o app fechado.

Os lembretes sao enviados pela VPS; mantenha a VPS ligada e com saida HTTPS liberada.
O horario exato depende da conexao, do iOS e dos modos Foco/Resumo de Notificacoes.
Dados e chaves: $INSTALL_DIR/storage (inclua arquivos ocultos nos backups).
Logs: cd $INSTALL_DIR && sudo docker compose --env-file .env.patinplanner -f compose.patinplanner.yaml logs --tail=100 app
Renovacao HTTPS: sudo certbot renew --dry-run
INFO
