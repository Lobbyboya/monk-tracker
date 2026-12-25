![Painel do Monk Tracker com o perfil de demonstração](docs/painel.png)

# Monk Tracker

**Monk Mode**

Aplicativo de hábitos e organização pessoal em português para Linux. O executável em Rust cria a janela GTK e gerencia a gravação. O WebKitGTK renderiza HTML, CSS e JavaScript incorporados ao binário. O painel e as importações de arquivos funcionam offline. As conexões com serviços externos são opcionais.

## Primeiros passos

O primeiro acesso mostra a rotina de Sofia. Em **Ajustes → Usar meu perfil**, digite seu nome para começar com os registros vazios. **Ver demonstração** volta aos exemplos sem apagar os dados pessoais. Em telas estreitas, use o botão de grade ao lado do menu.

- **Hábitos**. Clique no círculo para avançar uma unidade. O clique depois da conclusão retira uma unidade. Use **Ver tudo** para editar, consultar sequências, mudar a data ou marcar um dia anterior. O painel mostra até sete hábitos.
- **Humor**. Arraste a barra ou use as setas para registrar o dia. Clique numa data para ver o histórico e adicionar anotações.
- **Tarefas e agenda**. O filtro **Hoje** inclui pendências vencidas. **Todas** inclui também as futuras. Clique no nome para editar e no círculo para concluir. Selecione o dia na agenda para agendar um bloco.
- **Finanças**. Registre despesas em reais, consulte os meses e configure o orçamento. As categorias têm metas próprias.
- **Metas e entretenimento**. Acompanhe objetivos, próxima ação, livros, séries e filmes.
- **Saúde, fitness e nutrição**. Registre manualmente passos, sono, treinos e refeições.
- **Casa, diário, estudos e carreira**. Guarde tarefas domésticas, textos, sessões de estudo e objetivos profissionais.

A tela inicial foi reconstruída da imagem de referência. As ilustrações são vetoriais e as seções que não apareciam na captura foram interpretadas a partir dos nomes e controles visíveis. A saudação e os cartões usam o horário local e a mesma contagem de pendências do dia. O tema é claro e fixo.

## Tela inicial

Em **Ajustes → Tela inicial**, escolha **Completo** para ver todos os cartões ou **Foco** para concentrar o painel no resumo do dia, nos hábitos, nas tarefas e na agenda. Os atalhos rápidos ficam disponíveis em ambos. A escolha vale apenas para o perfil atual, e todas as seções continuam no menu.

## Integrações

Abra **Ajustes** no perfil pessoal. O app mostra os passos de configuração e abre as páginas dos provedores no navegador. Para conectar contas, instale `secret-tool` (pacote `libsecret` no Arch) e use um chaveiro compatível com Secret Service.

- **Google Agenda** — Em **Agenda → Conectar**, ative a API no [Google Cloud](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com), crie um cliente OAuth para computador, selecione o JSON e autorize a conta. O app lê o calendário principal. Consulte o [guia da agenda](docs/google.md).
- **Goodreads** — Baixe o CSV em [Export Library](https://www.goodreads.com/review/import), selecione o arquivo no app e revise os livros. Para atualizar, importe um novo CSV. O progresso em páginas é acompanhado localmente.
- **Trakt** — Em **Vincular conta**, crie o app em [My Apps](https://developer.trakt.tv/apps), informe o Client ID e autorize com o código. Use **Atualizar do Trakt** para consultar filmes e séries da lista e do histórico. Também é possível importar uma lista JSON com objetos `movie` ou `show` e identificadores `ids.trakt`.

Revise os títulos antes de importar. Uma nova importação reconhece o mesmo identificador externo, conserva o maior progresso e não envia alterações aos serviços. **Ctrl + Z** desfaz a importação na sessão atual.

Monk Tracker usa o Trakt e não tem endosso ou certificação do Trakt.

## Atalhos

| Teclas | Ação |
| --- | --- |
| Ctrl + H | Novo hábito |
| Ctrl + N | Nova tarefa |
| Ctrl + D | Entrada de diário |
| Ctrl + Z e Ctrl + Shift + Z | Desfazer e refazer na sessão atual |
| Esc | Fechar a caixa ou voltar ao início |
| ? ou F1 | Atalhos |
| Ctrl + Q ou Ctrl + W | Sair |

## Dados locais

O Monk Tracker mantém compatibilidade com os dados antigos do Ritmo e continua salvando as alterações no mesmo formato em `$XDG_DATA_HOME/ritmo/dados.json` ou, por padrão, em `~/.local/share/ritmo/dados.json`. Ambos os perfis ficam no mesmo arquivo, em texto simples. Cada gravação é validada e substitui atomicamente a anterior. Para fazer backup, feche o app e copie esse arquivo. Execute `monk-tracker check` com o app fechado para validar a estrutura dos perfis.

## Compilar e instalar

Use Rust estável com Cargo, GTK 3, WebKitGTK 4.1 e fontes de emoji. No Arch, os pacotes de execução são `gtk3`, `webkit2gtk-4.1` e `noto-fonts-emoji`. Para compilar, use também `base-devel` e `rust` ou rustup. Para os testes fora da tela, instale `xorg-server-xvfb`.

```sh
cargo build --release --locked
bin/test
bin/install-local
```

O instalador copia o binário para `~/.local/bin/monk-tracker`, além do ícone e da entrada de menu para seu usuário. A suíte usa uma pasta de dados temporária e percorre as seções da aplicação no próprio WebKitGTK. Sem Xvfb, abre brevemente a janela de teste no desktop.

As fontes Manrope e Instrument Serif e os ícones Lucide estão empacotados em `ui/vendor`, com suas licenças.

## Editar os painéis com OpenUI

Os arquivos [full.openui](tools/openui/full.openui) e [focus.openui](tools/openui/focus.openui) definem a composição dos cartões em [OpenUI Lang](https://github.com/thesysdev/openui). O [compilador local](tools/openui/compile.mjs) usa `@openuidev/lang-core` e Zod para definir a biblioteca de componentes e converter os dois painéis em chamadas aos cartões interativos do app. Os dados do perfil só entram quando o WebKitGTK desenha a tela.

O arquivo gerado [home.generated.js](ui/home.generated.js) acompanha o código. Isso permite compilar com Cargo e executar offline, sem Node, conta na Thesys ou chave de API. Para alterar os painéis, use Node e pnpm e inclua o arquivo gerado no mesmo commit.

```sh
pnpm --dir tools/openui install --frozen-lockfile --ignore-scripts
pnpm --dir tools/openui run build
pnpm --dir tools/openui run check
bin/test
```

## Migração para a web

A próxima versão roda no navegador, em TypeScript com Supabase, e está em construção em `web/` e `supabase/`. O app em Rust continua sendo a versão em uso.

- `web/src/core/legacy.ts` converte o `dados.json` em linhas do banco e de volta, e lista tudo o que precisou ajustar ou ignorar.
- `supabase/migrations/` tem as tabelas, as permissões por usuário e as funções transacionais.

```sh
pnpm install
pnpm typecheck
pnpm test
```

Os testes sobem um Postgres e um PostgREST temporários no Docker.

### Extensão de nova aba

Com `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` em `web/.env.local`, rode `bin/install-extension`. Em `chrome://extensions`, ative o **Modo do desenvolvedor**, clique em **Carregar sem compactação** e escolha a pasta mostrada pelo comando. Para atualizar, rode o comando de novo e clique em recarregar no cartão da extensão.
