# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository purpose

Personal macOS dotfiles, successor to the older [laptop](https://github.com/guilhermehilst/laptop) repo.

## Common commands

- `./script/install` — full install: sets up git config and symlinks tracked dotfiles into `$HOME`. Must run from the repo root (the entrypoint does `export DOTFILES_ROOT=$(pwd -P)`).
- No build, lint, or test commands exist in this repo.

`script/link_dotfiles` and `script/setup_git` are not standalone executables — they're sourced by `script/install` and depend on `DOTFILES_ROOT`, `SCRIPT_PATH`, and the helpers in [script/helpers/utils](script/helpers/utils) being loaded first.

## Architecture: what actually gets installed

[script/install](script/install) is the entrypoint. It sources, in order: [script/helpers/utils](script/helpers/utils) (logging + `link_dotfile`/`move_to_backup_dir` helpers), [script/xcode_select](script/xcode_select), [script/setup_git](script/setup_git), [script/homebrew](script/homebrew), [script/oh_my_zsh](script/oh_my_zsh), [script/set_macos_defaults](script/set_macos_defaults), [script/link_dotfiles](script/link_dotfiles), [script/herdr_app](script/herdr_app), [script/claude_plugins](script/claude_plugins), then [script/post_install_info](script/post_install_info).

[script/homebrew](script/homebrew) installs Homebrew non-interactively if `brew` is missing, installs `fzf` if needed, and opens an `fzf --multi` checklist of every `brew`/`cask` line in [config/homebrew/Brewfile](config/homebrew/Brewfile) (all pre-selected and marked with `✔`; `tap` lines are always kept). SPACE/TAB toggle, CTRL-A selects all, CTRL-D deselects all. Only the selected lines are written to a temp Brewfile and passed to `brew bundle`; unselected packages are skipped, never uninstalled. ESC, or ENTER with nothing marked, skips the bundle step. Without a TTY, or with `DOTFILES_BREW_ALL=1`, it installs the whole Brewfile. This is how the actual tooling (`mise`, neovim, rtk, eza, ripgrep, the terminal casks, etc.) lands on the machine — the Brewfile is *read* by `brew bundle`, never symlinked.

[script/set_macos_defaults](script/set_macos_defaults) also remaps Caps Lock → Control on every keyboard (including ones connected later) via the LaunchAgent [config/launchd/com.guilhermehilst.capslock-to-control.plist](config/launchd/com.guilhermehilst.capslock-to-control.plist), which runs `hidutil property --set UserKeyMapping` at each login. The plist is *copied* (not symlinked — launchd may ignore symlinked agents) into `~/Library/LaunchAgents` and reloaded with `launchctl bootout`/`bootstrap`, so re-running the install picks up edits. It doesn't show up in System Settings → Modifier Keys.

`link_dotfile <name> <source> <dest>` symlinks `$DOTFILES_ROOT/<source>` → `$HOME/<dest>`. If the destination already exists and isn't already the correct symlink, it's moved to `~/.dotfiles-backup/<dest>` first.

Currently-active symlinks (defined in [script/link_dotfiles](script/link_dotfiles), except the two git ones which come from [script/setup_git](script/setup_git)):

- `config/nvim` → `~/.config/nvim`
- `config/ghostty/config` → `~/.config/ghostty/config`
- `config/lazygit/config.yml` → `~/.config/lazygit/config.yml`
- `config/claude` → `~/.claude`
- `config/zsh/zshrc` → `~/.zshrc`
- `config/zsh/zprofile` → `~/.zprofile`
- `config/mise/config.toml` → `~/.config/mise/config.toml`
- `config/tmux/tmux.conf` → `~/.tmux.conf`
- `config/herdr-app/layouts/dotfiles.json` → `~/.config/herdr-app/layouts/dotfiles.json`
- `config/herdr-app/mods/{dotfiles-side,dotfiles-tabs,dotfiles-panel,dotfiles-new-menu,dotfiles-picker}` → `~/.config/herdr-app/mods/<same name>`
- `config/herdr-app/AGENTS.local.md` → `~/.config/herdr-app/AGENTS.local.md`
- `config/herdr-app/keys.json` → `~/.config/herdr-app/keys.json`
- `config/herdr-app/themes/gruvbox.json` → `~/.config/herdr-app/themes/gruvbox.json`
- `config/vim/vimrc` → `~/.vimrc`
- `config/gh/config.yml` → `~/.config/gh/config.yml`
- `config/tig/tigrc` → `~/.tigrc`
- `config/karabiner/karabiner.json` → `~/.config/karabiner/karabiner.json`
- `config/hammerspoon/init.lua` → `~/.hammerspoon/init.lua`
- `config/git/gitconfig` → `~/.gitconfig` (from `setup_git`)
- `config/git/gitignore_global` → `~/.gitignore_global` (from `setup_git`)

`mise` versions are declared in [config/mise/config.toml](config/mise/config.toml) (ruby + go + python + node, all `latest`); the binary itself comes from the Brewfile.

Of the `config/*` directories, `alacritty` is scaffolded and `herdr` is kept, but neither is wired into the installer (`config/homebrew` is consumed by `brew bundle` and `config/launchd` is copied by `set_macos_defaults`, neither is symlinked). Adding a new config means adding the files AND a corresponding `link_dotfile` call.

## Shell / zsh setup

[script/oh_my_zsh](script/oh_my_zsh) installs oh-my-zsh non-destructively (`KEEP_ZSHRC=yes RUNZSH=no CHSH=no`, so it never touches our `.zshrc` or changes the default shell). It's idempotent (guarded by a directory check).

The committed `config/zsh/zshrc` is intentionally minimal (oh-my-zsh bootstrap + essential aliases). Machine- or tool-specific setup (goenv, nvm, libpq, etc.) belongs in `~/.local.zsh`, which the committed `.zshrc` sources if present — the same local-override pattern as `~/.gitconfig.local`. Don't add machine-specific paths to the tracked `zshrc`.

## Herdr TUI (not installed)

Only the Herdr desktop app is used now, so the [Herdr](https://herdr.dev) TUI is out of the Brewfile and the installer. [config/herdr/config.toml](config/herdr/config.toml) and [script/herdr](script/herdr) stay in the repo in case it comes back. To restore it, add `brew "herdr"` back to the Brewfile, `link_dotfile "Herdr" "config/herdr/config.toml" ".config/herdr/config.toml"` to `script/link_dotfiles`, and `source "$SCRIPT_PATH/herdr"` after `claude_plugins` in `script/install`. tmux stays in the Brewfile because `overmind` depends on it.

Notes on those files, for when they're used again:

[config/herdr/config.toml](config/herdr/config.toml) ports the tmux habits: `ctrl+a` prefix (press twice to send a literal `ctrl+a`), `\`/`-` splits, Shift+arrows for tabs, Alt+arrows for panes, and date/time on the right of the tab bar.

- Only the file was symlinked, not `~/.config/herdr/`. That directory also holds machine-local logs, sockets, `session.json`, and `session-snapshots/`.
- `prefix+n` is a `[[keys.command]]` that runs `"$HERDR_BIN_PATH" workspace create --cwd "$HOME" --focus`, instead of the built-in `new_workspace`. The `terminal.new_cwd` setting is global (panes, tabs, and workspaces), so this keeps it at `follow` and splits still open in the current pane's directory. `$HERDR_BIN_PATH` is used because the command runs under `/bin/sh -lc`, which doesn't read `~/.zprofile`. Herdr disables a custom command whose key collides with a built-in binding, which is why `next_tab` is only `shift+right`.
- Validate edits with `herdr config check` and apply them to the running server with `herdr server reload-config`.

- [script/herdr](script/herdr) runs `herdr integration install claude`. That is what puts the Claude Code agent state in Herdr's sidebar. The install writes `~/.claude/hooks/herdr-agent-state.sh` and hook entries in `~/.claude/settings.json`, and neither is tracked, so the installer has to recreate them. The script is idempotent: it skips when `herdr integration status` reports `claude: current`. It runs after `claude_plugins` so it writes into the already-linked `~/.claude`, and it does `return 0` when `herdr` isn't installed.

## Herdr app (desktop)

The Herdr desktop app (`cask "herdr-app"` in the Brewfile) is a separate program from the TUI. It has its own herdr-core (`hc`, self-installed in `~/.local/bin`), its own sessions, and its own home in `~/.config/herdr-app/`. That home is the app's whole UI as files: `layouts/*.json`, `keys.json`, `settings.json`, and JS mods in `mods/<name>/`. The app rewrites its own `AGENTS.md` (the full reference) and `.d.ts` files there on every start, so read them but never edit them.

Only our pieces live in [config/herdr-app/](config/herdr-app/), each linked into the app home. Everything else there is app state. [config/herdr-app/AGENTS.local.md](config/herdr-app/AGENTS.local.md) describes them for agents; the app never overwrites that file. The pieces:

- **Layout** `layouts/dotfiles.json`: a clone of `main` with a full-width `workspace-status` bar, the cloned sidebar and tab mods, and the "Projeto" toggle and panel nodes. The node is `dotfiles-panel`, outside the per-space `panel` stack, so it stays open across spaces. Look choices we want on every machine are set as `default` in its root `options` (`pane_gaps: "4"`, `space_marks: "letter"`), not in `settings.json`. The root also sets the terminal font to match Ghostty (`"font": "MesloLGS Nerd Font"`, `font_size: 14.5`, `font_weight: 400`; the mods' `ui_font` stays Herdr's).
- **Clones** of shipped mods, made with `herdr-app do mod.clone`. Clones don't get Herdr updates.
  - `mods/dotfiles-side` (of `sheet-side`): the sidebar always shows the branch.
  - `mods/dotfiles-tabs` (of `sheet-tabs`): tabs show only their number, and "+" opens `dotfiles-new-menu`.
  - `mods/dotfiles-new-menu` (of `new-menu`) and `mods/dotfiles-picker` (of `picker`, opened by `cmd-p` and `ctrl-a w`).
- **New spaces open in the home folder.** Every entry point we own runs `space.new {folder: home(), machine: ""}` for this computer instead of the app default (the focused terminal's folder):
  - the sidebar buttons, through `newSpace()` in `dotfiles-side/spaces.js`;
  - `cmd-n` and `ctrl-a n`, through `dotfiles-panel.new-space`;
  - the tab-bar "+" menu and the picker.

  Remote machines keep the app default, since a mod can't know a remote home. The palette's own "New space" (`cmd-shift-p`) can't be changed.
- **Panel** `mods/dotfiles-panel`: Git/PRs (via `gh`) and local services (docker compose, overmind, listening ports) for the focused terminal's folder. `data.js` holds the shell scripts and parsers with no Herdr imports, so they can be exercised with `node`. `main.js` is the view. The panel only works while its node and the window are visible (`window().visible`).
- **Keys** `keys.json`: the app defaults plus the TUI/tmux habits.
  - `ctrl-a` works as a prefix through two-key sequences (`"ctrl-a \\"`, `"ctrl-a h"`, ...), and `ctrl-a ctrl-a` sends `^A` (terminal section).
  - Shift+arrows switch tabs (left/right) and spaces (up/down); Ctrl+Shift+left/right moves a tab.
  - Alt+arrows switch panes. They are overridden in the `terminal` section too, replacing the default word-jump `send:`.
  - `cmd-enter` toggles macOS full screen, like Ghostty. The app has no full-screen command, so the key runs the mod command `dotfiles-panel.fullscreen`, which calls gpui-kit's global `window.toggle_fullscreen()`. Like `ctrl-a n`, it only works in the Dotfiles layout.
  - Once edited, the file no longer receives new default shortcuts from app upgrades.
  - `keys.json` doesn't expand `~` or `$HOME`, so `ctrl-a n` runs the mod command `dotfiles-panel.new-space` instead of a fixed path. The panel's toggle copy handles it: it is always visible, and mod commands reach only visible copies. It calls `space.new {folder: home(), machine: ""}`. Because of this, `ctrl-a n` and `cmd-n` only work in the Dotfiles layout.
- **Theme** `themes/gruvbox.json`: Gruvbox Dark, applied by the layout root's `"theme": "gruvbox"`.

Not tracked, on purpose: `settings.json` (written by the Settings screen), `shared.json` (the selected layout, Files/Changes panels, agents sort, space colors), `view.json`, `window.json` and `layouts/.state/` are app state.

[script/herdr_app](script/herdr_app) seeds two of those app-state files, only when they don't exist yet: `shared.json` with `"layout": "dotfiles"` (the welcome doesn't touch that key) and `settings.json` with `"updates": "off"` (Homebrew manages the cask). It never edits existing ones, since the app rewrites them whole and the last write wins. The only manual step on a new machine, listed in [script/post_install_info](script/post_install_info), is opening the app once (the welcome installs herdr-core). If the app ran before the install, pick the layout and turn off updates in Settings.

Gotchas:

- The app reads files through symlinks, but its live reload doesn't see edits made through them. After editing, run `touch -h ~/.config/herdr-app/mods/<mod>` for a mod, or switch layouts and back for the layout.
- In a mod, read props with `props()` from `"herdr"`. The `init(props)` argument doesn't carry the layout block's `content.props`.
- The app writes `gpui-kit.d.ts` and `jsconfig.json` into every mod folder. Both are gitignored.
- If `keys.json` disappears, the app recreates the default one immediately, so `link_dotfile` can lose the race while the app is running. Swap it atomically: `ln -s <target> .keys.json.link && mv -f .keys.json.link keys.json`.
- Validate with `herdr-app check ~/.config/herdr-app/mods/<mod>` and look at the result with `herdr-app shot <file.png>`.

## Git setup quirk

[script/setup_git](script/setup_git) interactively prompts for name/email and renders `config/git/gitconfig_local` (which contains literal `AUTHORNAME`/`AUTHOREMAIL` placeholders) into `~/.gitconfig.local` via `sed`. The committed `gitconfig_local` is a template, not a working config — don't "fix" the placeholders.

## Claude Code config layout

`config/claude/` is symlinked to `~/.claude/` as a whole, but [.gitignore](.gitignore) tracks only `commands/`, `skills/`, and `agents/` under it. Everything else (sessions, projects, todos, telemetry, history, plugins, etc.) is machine-local state and intentionally ignored.

When adding a Claude command or skill, place it in `config/claude/commands/<name>.md` or `config/claude/skills/<skill-name>/SKILL.md` and it'll be tracked automatically.

Claude Code plugins are installed by [script/claude_plugins](script/claude_plugins) via the `claude plugin` CLI (idempotent: skips what `claude plugin list --json` already reports). To add a plugin, append `<plugin>@<marketplace>` to `CLAUDE_PLUGINS`; if the marketplace is new, also add `<name>=<owner/repo>` to `CLAUDE_MARKETPLACES`. It runs after `link_dotfiles` so the plugins land in the already-linked `~/.claude`, and it skips itself (`return 0`, since it's sourced) when `claude` isn't installed.

The `tmux-status` plugin lives in its own repo, [guilhermehilst/claude-tmux-status](https://github.com/guilhermehilst/claude-tmux-status): its hooks write the Claude Code state into the tmux window option `@claude_status`, and [config/tmux/tmux.conf](config/tmux/tmux.conf) renders it as a colored `●` next to `#W` (turning `done` into `idle` when the window is visited).

The `macos-notify` plugin lives in [guilhermehilst/claude-macos-notify](https://github.com/guilhermehilst/claude-macos-notify): its hooks show a macOS notification with sound (via `terminal-notifier`, from the Brewfile) when Claude finishes or is waiting for you, skipping it when the session's Ghostty/tmux window is already in focus. Claude Code's own native notifications must be turned off (`/config` → Notifications → `notifications_disabled`, stored as `preferredNotifChannel` in `~/.claude.json`). Otherwise their escape sequence passes through tmux (`allow-passthrough on`) and Ghostty shows a duplicate macOS notification. `~/.claude.json` isn't tracked, so this is a manual step listed in [script/post_install_info](script/post_install_info).

The `chrome-devtools-mcp` plugin (from [ChromeDevTools/chrome-devtools-mcp](https://github.com/ChromeDevTools/chrome-devtools-mcp)) gives Claude control of Chrome (navigate, click, screenshots, console/network/performance). Its MCP server runs via `npx`, so it depends on the `node` installed by mise.

## Conventions

- Commit messages follow Conventional Commits in **Portuguese (BR)**. See [config/claude/commands/commit.md](config/claude/commands/commit.md) for the exact rules: imperative verbs (`adiciona`, not `adicionado`), description ≤50 chars including `tipo(escopo):`, no Claude/AI attribution.
- Claude commands and skills in this repo are authored in Portuguese (BR).
