# Google Agenda

A página Agenda pode mostrar os eventos do calendário principal da sua conta Google. O acesso é somente leitura. O app não cria, altera nem apaga nada no Google. A integração existe apenas no perfil pessoal, nunca no de demonstração.

## Preparar o cliente OAuth

O app não traz credenciais prontas. É preciso criar um cliente seu, uma única vez.

1. No [Google Cloud](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com), crie ou escolha um projeto e ative a **Google Calendar API**.
2. Em **Google Auth Platform**, configure o app com público **Externo** e adicione seu e-mail em **Público-alvo › Usuários de teste**.
3. Em **Clientes**, crie um cliente do tipo **App para computador** e baixe o JSON.
4. No perfil pessoal, abra **Agenda › Conectar** e selecione o arquivo.

O app copia o identificador e o segredo do cliente para `~/.config/monk-tracker/google-client.json`, com permissão 0600. Você também pode colocar o JSON baixado diretamente nesse caminho. Depois disso, o arquivo original pode ser apagado.

Enquanto o projeto está em **Teste**, o Google encerra a autorização após 7 dias e é preciso conectar de novo.

## Conectar

Confira o e-mail da conta e autorize no navegador em até 5 minutos. Se outra conta for autorizada, o app recusa a conexão, revoga a permissão recebida e não guarda nada.

São pedidas as permissões `openid`, `email` (para conferir a conta) e `calendar.events.readonly`.

## Uso

- Os eventos do Google têm a etiqueta **Google**, entram nas contagens e não podem ser editados no app.
- Cada ocorrência de um evento recorrente aparece no seu dia. Eventos de vários dias aparecem em todos eles.
- Eventos cancelados, convites recusados e locais de trabalho ficam de fora.
- Se um evento local tiver o mesmo título, dia e horário de um do Google, só o local é exibido.
- A atualização é automática a cada 15 minutos, quando a agenda é aberta ou a janela recebe foco. **Atualizar** consulta na hora.
- Ficam guardados os eventos de 31 dias atrás até 93 dias à frente. Semanas fora desse período são consultadas ao navegar e não são gravadas.
- Outros calendários da conta não são lidos.

## Onde ficam os dados

| Dado | Local |
| --- | --- |
| Sugestão opcional de e-mail | `~/.config/monk-tracker/calendar-account`, em texto simples |
| E-mail e token de renovação | Chaveiro do sistema, por `secret-tool` |
| Cliente OAuth | `~/.config/monk-tracker/google-client.json` |
| Cópia dos eventos e e-mail | Perfil pessoal em `dados.json`, em texto simples |

Os tokens nunca chegam à interface em JavaScript. O token de acesso não é gravado. **Desconectar** revoga a autorização, limpa o chaveiro e apaga a cópia dos eventos. O arquivo do cliente permanece.

Sem internet, a revogação não é concluída e o app avisa. Remova o acesso em [myaccount.google.com/connections](https://myaccount.google.com/connections).

## Para desenvolvimento

`google::handle` em `src/google.rs` atende `status`, `configure`, `console`, `connect`, `cancel`, `events` e `disconnect`. As chamadas bloqueiam e devem rodar fora da thread da interface. `cancel` precisa rodar em paralelo a `connect`. Com a feature `smoke`, o módulo não acessa o chaveiro nem a rede.

Consulte [OAuth para apps de computador](https://developers.google.com/identity/protocols/oauth2/native-app) e [events.list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list).
