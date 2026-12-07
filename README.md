# Fênix VPN

Instalador de servidor VPN **WireGuard** da Fênix. Instala em cerca de 1 minuto num VPS Linux (Ubuntu, Debian e outros) e gera o QR code para o celular.

Baseado no projeto [angristan/wireguard-install](https://github.com/angristan/wireguard-install) (licença MIT). Esta versão tem nome Fênix, textos em português e clientes com nome `fenix-*`.

## Instalar (no VPS, como root)

```bash
curl -O https://raw.githubusercontent.com/fjreidamoedaantiga/fenix-vpn/main/fenix-wireguard.sh
bash fenix-wireguard.sh install --endpoint SEU_IP_OU_DOMINIO --client fenix-celular
```

O arquivo do primeiro cliente fica em `/root/wg0-client-fenix-celular.conf`.

## Adicionar, listar e remover clientes

```bash
bash fenix-wireguard.sh client add fenix-tv
bash fenix-wireguard.sh client list
bash fenix-wireguard.sh client revoke fenix-tv
bash fenix-wireguard.sh server status
```

## No celular

1. Instale o app **WireGuard** (grátis, Android e iPhone).
2. Toque em **+** e em **Ler código QR**, e aponte para o QR do cliente (ou **Importar de arquivo** com o `.conf`).
3. Dê um nome (ex.: Fênix VPN) e ative a chave.

## Licença

MIT. Copyright (c) 2019 angristan. Adaptação Fênix.
