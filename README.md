![Painel do Ritmo com o perfil de demonstração](docs/painel.png)

# Ritmo

Aplicativo de hábitos e organização pessoal em português para Linux. O executável em Rust cria a janela GTK e gerencia a gravação. O WebKitGTK renderiza HTML, CSS e JavaScript incorporados ao binário. Funciona sem servidor, conta ou conexão com a internet.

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

O Ritmo salva as alterações em `$XDG_DATA_HOME/ritmo/dados.json` ou, por padrão, em `~/.local/share/ritmo/dados.json`. Ambos os perfis ficam no mesmo arquivo, em texto simples. Cada gravação é validada e substitui atomicamente a anterior. Para fazer backup, feche o app e copie esse arquivo. Execute `ritmo check` com o app fechado para validar a estrutura dos perfis.

## Compilar e instalar

Use Rust estável com Cargo, GTK 3, WebKitGTK 4.1 e fontes de emoji. No Arch, os pacotes de execução são `gtk3`, `webkit2gtk-4.1` e `noto-fonts-emoji`. Para compilar, use também `base-devel` e `rust` ou rustup. Para os testes fora da tela, instale `xorg-server-xvfb`.

```sh
cargo build --release --locked
bin/test
bin/install-local
```

O instalador copia o binário para `~/.local/bin/ritmo`, além do ícone e da entrada de menu para seu usuário. A suíte usa uma pasta de dados temporária e percorre as seções da aplicação no próprio WebKitGTK. Sem Xvfb, abre brevemente a janela de teste no desktop.

As fontes Manrope e Instrument Serif e os ícones Lucide estão empacotados em `ui/vendor`, com suas licenças.
