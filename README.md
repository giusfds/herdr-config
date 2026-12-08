# herdr-config

My Herdr app setup (`~/.config/herdr-app`).

- **Spaces sidebar** (`mods/my-side`): two-line space cards; clicking a space goes to its terminal, not its agent.
- **Claude subagents** in the Agents list as a fold under their orchestrator; click one to read its conversation live (`mods/subagent-view`, hook in `claude/`).
- **Claude Code status line** (`claude/statusline.py`): model · folder (branch) · Contexto / 5h / Semana %, limits from Codenotch. `install.sh` links it and sets it in `~/.claude/settings.json` if none is set.
- **Cmd+J** jumps to the agent that needs you (newest first), else one that finished.
- **Context per agent** in the Agents list, subagents too (`mods/my-side/ctx.py`, fed by the status line).
- **Spaces** show changed files (`±3`); tabs show how long their agent has been working; inactive tabs are shorter.
- **Git** (`mods/my-git`): a strip above the sidebar footer shows the focused folder's branch, changed files and ↑push / ↓pull. Click it for the review dialog: each hunk has Aprovar / Pular (like `git add -p`), approved ones Desfazer; commit only what was approved (Material file icons, like Files; ✨ IA: `claude -p --model haiku` writes the message from the approved diff, in the repo's commit style), pull and push.
- **Sounds**: done is a soft Glass, needs-you is Funk twice (`claude/make-sounds.py`). Accent: VS Code blue in `settings.json`.
- **Token usage** in the tab bar (`mods/my-tabs`): focused session's context plus the plan's 5h/weekly limits (read from Codenotch).
- **Material Icon Theme** icons in the Files panel (`mods/my-files`).
- Codenotch-like alert sounds (Glass when done, Funk when blocked).

## Install on another Mac

With Herdr installed and opened once:

```sh
cd ~/.config/herdr-app
git init -b main
git remote add origin https://github.com/giusfds/herdr-config.git
git fetch origin
git checkout -f -B main origin/main
sh install.sh
```

Update later with `git pull` in `~/.config/herdr-app`.

## Credits

- Material icons: [PKief/vscode-material-icon-theme](https://github.com/material-extensions/vscode-material-icon-theme), MIT (`mods/my-files/material/LICENSE.txt`).
- `my-side`, `my-tabs` and `my-files` started as clones of Herdr's shipped `sheet-side`, `sheet-tabs` and `files` mods.
