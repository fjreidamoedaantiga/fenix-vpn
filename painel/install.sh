#!/bin/bash
# Instalador do Painel Fenix VPN (SSH/VPN). Ubuntu/Debian, como root.
# Uso:  curl -fsSL https://raw.githubusercontent.com/fjreidamoedaantiga/fenix-vpn/main/painel/install.sh | DOMAIN=painel.seudominio.com bash
# Variaveis: DOMAIN (obrigatorio p/ HTTPS), ADMIN_USER (padrao Luciano), ADMIN_PASS (padrao: gerada e salva em /root/fenix-painel-admin.txt)
set -e
[ "$(id -u)" = 0 ] || { echo "Rode como root"; exit 1; }
RAW=${RAW:-https://raw.githubusercontent.com/fjreidamoedaantiga/fenix-vpn/main/painel}
APP=/opt/fenix-painel
ADMIN_USER=${ADMIN_USER:-Luciano}
command -v node >/dev/null || { apt-get update -y && apt-get install -y nodejs; }
NV=$(node -v | sed 's/v\([0-9]*\).*/\1/'); [ "$NV" -ge 18 ] || { echo "Precisa de Node 18+"; exit 1; }
mkdir -p $APP/data; chmod 700 $APP/data
curl -fsSL $RAW/server.js -o $APP/server.js
# grupo e sshd: usuarios do painel so fazem tunel (sem shell)
getent group fenixssh >/dev/null || groupadd fenixssh
cat > /etc/ssh/sshd_config.d/fenix.conf <<'X'
Match Group fenixssh
    PasswordAuthentication yes
    PermitTTY no
    X11Forwarding no
    AllowTcpForwarding yes
    AllowAgentForwarding no
X
sshd -t && systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
# admin inicial
if [ ! -s $APP/data/db.json ]; then
  if [ -z "$ADMIN_PASS" ]; then ADMIN_PASS=$(head -c 12 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 12); echo "Usuario: $ADMIN_USER  Senha: $ADMIN_PASS" > /root/fenix-painel-admin.txt; chmod 600 /root/fenix-painel-admin.txt; echo "Senha inicial salva em /root/fenix-painel-admin.txt (troque em Configuracoes)"; fi
  printf '%s\n%s\n' "$ADMIN_USER" "$ADMIN_PASS" > $APP/data/admin.init; chmod 600 $APP/data/admin.init
fi
cat > /etc/systemd/system/fenix-painel.service <<X
[Unit]
Description=Painel Fenix VPN
After=network.target
[Service]
WorkingDirectory=$APP
ExecStart=$(command -v node) $APP/server.js
Restart=always
Environment=PORT=8088
MemoryMax=200M
[Install]
WantedBy=multi-user.target
X
systemctl daemon-reload; systemctl enable --now fenix-painel
sleep 1; systemctl is-active fenix-painel
# HTTPS pelo Caddy, se existir e houver DOMAIN
if [ -n "$DOMAIN" ] && command -v caddy >/dev/null && [ -f /etc/caddy/Caddyfile ]; then
  grep -q "^$DOMAIN" /etc/caddy/Caddyfile || printf '\n%s {\n    encode gzip\n    reverse_proxy 127.0.0.1:8088\n}\n' "$DOMAIN" >> /etc/caddy/Caddyfile
  caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 && systemctl reload caddy && echo "HTTPS: https://$DOMAIN"
else echo "Sem Caddy/DOMAIN: painel em http://127.0.0.1:8088 (coloque um proxy HTTPS na frente)"; fi
