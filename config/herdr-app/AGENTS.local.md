# Setup do Guilherme (versionado no dotfiles)

Estes arquivos vêm do repositório de dotfiles (`config/herdr-app/` em
`~/Projects/dotfiles`) e estão linkados aqui com symlink pelo `script/link_dotfiles`.
Edite sempre o arquivo do repositório.

- `layouts/dotfiles.json`: layout "Dotfiles", clonado do `main` (0.1.21). Muda:
  - as escolhas de Look que valem em toda máquina são `default` nas `options` da raiz (`pane_gaps: "4"`, `space_marks: "letter"`), e não no `settings.json`;
  - a raiz define a fonte do terminal igual à do Ghostty: `"font": "MesloLGS Nerd Font"`, `font_size: 14.5`, `font_weight: 400` (a `ui_font` dos mods continua a do Herdr);
  - a raiz virou uma coluna, com uma barra de status de 28px embaixo (mod `workspace-status`, que vem com o app);
  - usa `dotfiles-side` e `dotfiles-tabs` no lugar de `sheet-side` e `sheet-tabs`;
  - a tab bar virou `tabs-row`: as tabs, mais o botão `dotfiles-panel-toggle` (props `role: "toggle"`);
  - o `work-body` ganhou o nó `dotfiles-panel` (408px: 8px de espaço + cartão com o mod `dotfiles-panel`), fora da pilha `panel` de Files/Changes.
- `mods/dotfiles-side/`: clone do `sheet-side`. Mostra a branch nos spaces sempre, inclusive main e master (`gitTail` em `spaces.js`). Os botões de novo space (o "+" de Spaces, o "+" de cada máquina e o menu de máquinas) usam `newSpace()` de `spaces.js`.
- `mods/dotfiles-tabs/`: clone do `sheet-tabs`. As tabs mostram só o número (o mesmo do cmd-1..9); o nome fica no tooltip. O "+" abre o `dotfiles-new-menu`.
- `mods/dotfiles-new-menu/`: clone do `new-menu` (o menu do "+" das tabs). A linha "New space" cria o space na home.
- `mods/dotfiles-picker/`: clone do `picker` (`cmd-p` e `ctrl-a w`). A linha "New space" deste computador cria o space na home.
- `mods/dotfiles-panel/`: painel "Projeto", com as abas Git (branch, alterações, commits não enviados, PR da branch e meus PRs abertos via `gh`) e Serviços (docker compose, overmind e portas abertas por processos da pasta). Segue a pasta do terminal em foco e só trabalha com o painel e a janela visíveis. `data.js` tem os scripts e o parse, sem imports do Herdr; `main.js` tem a view. Comandos para o keys.json: `dotfiles-panel.git`, `dotfiles-panel.svc` e `dotfiles-panel.refresh` (tratados pelo painel) e `dotfiles-panel.new-space` e `dotfiles-panel.fullscreen` (tratados pelo botão da tab bar, que está sempre visível: o primeiro cria um space na `home()` deste computador; o segundo alterna o fullscreen do macOS com `window.toggle_fullscreen()` do gpui-kit, porque o app não tem esse comando).

- `keys.json`: o padrão do app mais os atalhos portados do Herdr TUI e do tmux:
  - prefix `ctrl-a` como sequência de duas teclas: `\`/`v` divide à direita, `-` divide embaixo, `h/j/k/l` troca de pane, `c` abre tab, `p` vai à tab anterior, `,` renomeia a tab, `x` fecha o pane, `z` dá zoom, `1..9` escolhe a tab, `w` abre o picker e `n` cria um space na home (via `dotfiles-panel.new-space`);
  - `ctrl-a ctrl-a` manda `^A` ao shell;
  - `shift-left/right` troca de tab, `ctrl-shift-left/right` move a tab e `shift-up/down` troca de space;
  - `alt-setas` troca de pane, inclusive na seção `terminal`, onde substitui o "andar por palavra" padrão;
  - `cmd-enter` alterna o fullscreen (via `dotfiles-panel.fullscreen`), como no Ghostty.
- `themes/gruvbox.json`: Gruvbox Material Dark, a mesma paleta do tema do Ghostty, aplicado pela raiz do layout (`"theme": "gruvbox"`). A seleção é `#45403d`, e não invertida como no Ghostty, porque o tema do Herdr não tem cor de texto para a seleção.

Regra do novo space: um space local abre em `home()` (`space.new {folder: home(), machine: ""}`), e não na pasta do terminal em foco. Numa máquina remota fica o padrão do app. Vale para os botões do sidebar, `cmd-n` e `ctrl-a n` (via `dotfiles-panel.new-space`), o "+" das tabs e o picker. Não vale para o "New space" da paleta (`cmd-shift-p`), que é do app; e o "Go to space or tab…" da paleta ainda abre o `picker` original.

Fora do versionamento, de propósito: `settings.json`, `shared.json`, `view.json`, `window.json` e `layouts/.state/` são estado do app. Numa instalação nova, o `script/herdr_app` do dotfiles cria o `shared.json` com `"layout": "dotfiles"` e o `settings.json` com `"updates": "off"`, só se eles ainda não existirem (nunca edita os existentes). Ele também grava `AppleFontSmoothing = 0` no domínio `dev.herdr.app`: sem isso, o GPUI engrossa o traço do texto (mais forte quanto mais claro o texto) e o terminal fica mais grosso que o do Ghostty. O GPUI lê a chave uma vez por processo, então ela vale ao reabrir o app. O único passo manual (abrir o app e concluir o welcome) está no `script/post_install_info`.

Cuidados:

- O `keys.json` foi editado, então o app não acrescenta mais os atalhos padrão das versões novas. Compare com o padrão a cada atualização.
- O `keys.json` não expande `~` nem `$HOME`. Por isso o `ctrl-a n` e o `cmd-n` chamam o mod, que descobre a home com `home()`. O `cmd-enter` também chama o mod (`dotfiles-panel.fullscreen`). Os três só funcionam no layout Dotfiles, porque é lá que fica o botão.
- Para trocar o `keys.json` por um symlink com o app aberto, crie o link com outro nome e renomeie por cima (`ln -s … .keys.json.link && mv -f .keys.json.link keys.json`). Se o arquivo sumir, o app recria o padrão na hora.
- O app não percebe edições feitas pelo symlink. Depois de editar, recarregue: `touch -h ~/.config/herdr-app/mods/<mod>` para um mod, ou troque de layout e volte para o layout.
- Os clones não recebem as atualizações do Herdr. Ao atualizar o app, compare cada clone (`sheet-side`, `sheet-tabs`, `new-menu`, `picker`) com a versão nova e traga só o necessário.
- `gpui-kit.d.ts` e `jsconfig.json` dentro dos mods são gerados pelo app e ficam fora do git.
- Valide sempre com `herdr-app check ~/.config/herdr-app/mods/<mod>` e confira com `herdr-app shot`.
