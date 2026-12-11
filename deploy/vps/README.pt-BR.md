# PatinPlanner na VPS

Instalador para **Ubuntu ou Debian com systemd**, usando a versão personalizada deste projeto. Ele compila a imagem localmente, instala Docker com Compose, configura um site no Nginx do host e emite um certificado Let's Encrypt com renovação automática.

Configuração padrão:

| Item | Valor |
| --- | --- |
| Endereço público | `https://patinplanner.duckdns.org` |
| Aplicação Docker | `127.0.0.1:8189` → contêiner `3000` |
| Nginx do host | `80` para certificado/redirecionamento, `443` para HTTPS |
| Instalação | `/opt/patinplanner` |
| Dados, backups, módulos e documentos | `/opt/patinplanner/storage` |
| Fuso do servidor | `America/Sao_Paulo` |

A porta **8189 é interna**. Você abre o domínio sem informar uma porta. Se quiser HTTPS público em 8189, consulte a alternativa abaixo.

## Instalar

No firewall da VPS e do provedor, libere entrada TCP **80 e 443**. Não é necessário expor 8189. Mantenha a saída HTTPS e DNS disponível para downloads, certificados e envio das notificações. O registro A do DuckDNS deve apontar para a VPS; se houver um registro AAAA, ele também precisa chegar à mesma VPS por IPv6. Não é necessário fornecer o token DuckDNS.

Envie `patinplanner-vps.tar.gz` para a VPS. Por exemplo, no seu computador:

```sh
scp patinplanner-vps.tar.gz root@IP_DA_VPS:/root/
```

Na VPS:

```sh
cd /root
tar -xzf patinplanner-vps.tar.gz
cd patinplanner
sudo bash install-patinplanner.sh
```

Opcionalmente, informe um e-mail real de contato para o certificado:

```sh
sudo bash install-patinplanner.sh --email seu-email@exemplo.com
```

A primeira compilação pode levar vários minutos. Ao concluir, abra **https://patinplanner.duckdns.org** e crie sua conta. Confirme o fuso horário do seu espaço nas configurações; datas dos lembretes usam esse fuso, enquanto `TZ` também define os horários operacionais do servidor.

Se o Nginx do host já atende outros sites, o instalador adiciona somente `patinplanner.conf`. Ele não para outros proxies, não troca o site padrão e recusa um domínio que já tenha outra configuração. Se 80/443 pertencem a um contêiner de Nginx Proxy Manager, siga a seção de proxy existente.

## Notificações no iPhone

1. Use **iOS 16.4 ou posterior** e abra o endereço HTTPS no Safari.
2. Toque em **Compartilhar → Adicionar à Tela de Início**.
3. Abra **PatinPlanner pelo ícone** instalado, entre na sua conta e vá a **Configurações → Notificações**.
4. Ative **Ativar neste dispositivo** e aceite a permissão do iOS.
5. Toque em **Enviar notificação de teste**. Depois crie um lembrete para os próximos minutos, feche o aplicativo e confira a entrega.

As notificações podem chegar com o aplicativo fechado: a VPS executa o agendador e envia o Web Push, e o service worker apresenta a notificação. A VPS precisa permanecer ligada. O agendador de lembretes verifica os vencimentos a cada minuto; conexão, permissões, Foco e Resumo de Notificações do iPhone podem afetar a apresentação. Não é um alarme local com entrega garantida no segundo exato. Lembretes criados somente para outro canal, sem Web Push, precisam ser ajustados para usar push.

O instalador define `BASE_URL` e `VAPID_SUBJECT` como a origem HTTPS pública. As chaves VAPID são geradas pelo aplicativo e persistidas no banco de dados. As chaves de criptografia e sessão ficam em `storage/data/.secrets`; atualizações preservam esse diretório. Não apague ou regenere essas chaves: as inscrições dos dispositivos e os dados dependem delas.

Fontes: [Web Push no iOS — WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), [Apple: envio de Web Push](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers).

## Se você quer HTTPS público em 8189

Use outra porta para a aplicação interna:

```sh
sudo bash install-patinplanner.sh --https-port 8189 --app-port 8190
```

O endereço será `https://patinplanner.duckdns.org:8189`. Libere TCP 80 e 8189 no firewall. O DNS não informa portas. A porta 80 continua necessária para emissão e renovação do certificado HTTP-01. Use sempre a mesma origem ao instalar no iPhone: mudar domínio ou porta muda a identidade do app, das passkeys e das inscrições push.

Fonte: [Let's Encrypt: desafios de validação](https://letsencrypt.org/docs/challenge-types/).

## Proxy existente ou Nginx Proxy Manager

Se já existe uma entrada para esse domínio, não execute o provisionamento Nginx automático. Copie o pacote para uma pasta própria, crie os diretórios `storage` e execute o Compose diretamente:

```sh
mkdir -p storage/{data,backups,modules,documents}
docker compose -f compose.patinplanner.yaml up -d --build --wait
```

As variáveis padrão já usam `https://patinplanner.duckdns.org` e a porta local 8189. No **Nginx do host**, configure o domínio com certificado válido e encaminhe para `http://127.0.0.1:8189`, enviando `Host`, `X-Forwarded-For` e `X-Forwarded-Proto: https`. O arquivo `deploy/vps/nginx-https.conf.template` mostra os limites de upload e cabeçalhos; substitua os marcadores antes de usar.

No **Nginx Proxy Manager em Docker**, `127.0.0.1` aponta para o próprio contêiner do proxy. Conecte o PatinPlanner à rede Docker já usada pelo proxy. Exemplo de `compose.proxy.yaml` (substitua `REDE_DO_NPM` pelo nome real):

```yaml
services:
  app:
    networks:
      default: {}
      proxy:
        aliases: [patinplanner-app]
networks:
  proxy:
    external: true
    name: REDE_DO_NPM
```

```sh
docker compose -f compose.patinplanner.yaml -f compose.proxy.yaml up -d --build --wait
```

No Proxy Host do NPM: domínio `patinplanner.duckdns.org`, protocolo de destino `http`, hostname `patinplanner-app`, porta `3000`, certificado Let's Encrypt, **Force SSL** ativado e cache de assets desativado. Nas opções avançadas, use `client_max_body_size 140m;`. Preserve esse arquivo extra nos comandos de atualização. O NPM administra a renovação do certificado nesse modo; o Certbot do instalador não é usado. Não publique a aplicação em HTTP para o iPhone.

## Atualização e operação

Para atualizar, extraia um novo pacote em uma pasta de origem e execute novamente `sudo bash install-patinplanner.sh` com as mesmas opções. O instalador copia apenas o código, mantém os diretórios de dados e não troca as chaves existentes. Não use a imagem upstream: ela não contém suas personalizações PatinPlanner.

```sh
cd /opt/patinplanner
sudo docker compose --env-file .env.patinplanner -f compose.patinplanner.yaml ps
sudo docker compose --env-file .env.patinplanner -f compose.patinplanner.yaml logs --tail=100 app
sudo nginx -t
sudo certbot renew --dry-run
sudo systemctl status certbot.timer
```

Para uma cópia integral consistente, pare brevemente a aplicação antes de arquivar `storage` e `.env.patinplanner`, incluindo os arquivos ocultos, e inicie-a novamente. Armazene essa cópia fora da VPS: ela contém o banco e suas chaves. O aplicativo também oferece backups nas configurações.

Se o certificado falhar, verifique os registros A/AAAA e as portas do firewall do provedor e da VPS. O instalador pode ser executado novamente após corrigir o acesso. Ele não altera automaticamente as regras de firewall.

Se o teste push não chegar, confirme que abriu pelo ícone instalado, permitiu notificações nos Ajustes do iOS e está usando o mesmo endereço HTTPS. Confira os logs procurando erros de push, confirme a saída HTTPS para os serviços Apple e use a opção de reparo/reinscrição da tela de notificações. O teste real de entrega precisa ser feito no seu iPhone.

## Gerar outro pacote a partir do projeto

```sh
node scripts/package-patinplanner-vps.mjs
```

Saída: `artifacts/patinplanner-vps.tar.gz` e seu SHA-256. O pacote inclui somente código e o instalador, sem `.env`, banco, backups, credenciais, `.git` ou `node_modules`. Os arquivos de shell são normalizados para LF.
