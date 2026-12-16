# herdr-config

My Herdr app setup (`~/.config/herdr-app`): a window for terminals and coding agents, where I can see at a glance what each agent is doing and where.

## How it works today

### Agents, one branch each

Every agent can run in its own git branch, so the sidebar shows which branch (and which changed files) belongs to which agent.

1. Click **+** in the tab bar (`mods/my-new-menu`, a clone of `new-menu`).
2. Turn **In its own branch** on (it is remembered).
3. Pick the agent (click, or 1-9). The *New worktree* dialog asks for a branch name.
4. Herdr runs `git worktree add -b <branch> <worktrees dir>/<repo>/<branch>` and opens it as a **new space** with the agent already running there.

With the toggle off, the agent starts as a plain tab in the current folder, as before. Existing branches are checked out instead of created. Worktree spaces nest under their repo in the sidebar and show branch, ↑/↓ and `±N` changed files. Checkouts live in `~/.herdr/worktrees` unless `worktrees.directory` is set in `settings.json`. Merging and removing is manual (space menu → *Remove worktree* deletes the checkout, the branch stays).

Also:

- **Own branch is on by default** (turn it off in the + menu, it is remembered). The dialog (`mods/my-worktree`, a clone of `worktree`) asks for an optional **task**, sends it as the agent's first message and suggests the branch name from it (`fix-the-login-bug`); with no task the suggestion is `<agent>-MMDD-HHMM`. Edit the branch field to override.
- **Branch next to each agent** in the Agents list (`mods/my-side/agents.js`).
- **⚠ when agents collide**: two or more agents working or waiting on you in the same git folder that already has changed files get a ⚠ (tooltip explains). It checks the folder, not individual files: Herdr cannot tell which agent touched which file.
- **PR and cleanup** in the git dialog (`mods/my-git`, needs `gh`): *Abrir PR* pushes if needed and runs `gh pr create --fill`; once a PR exists the chip shows `PR #n · state` (click opens it); when it is merged and the folder is a worktree, *Limpar worktree* closes the space, removes the checkout and deletes the branch (`-d`, or `-D` only if GitHub says the PR was merged, e.g. squash).

### Everything else

- **Spaces sidebar** (`mods/my-side`): two-line space cards; clicking a space goes to its terminal, not its agent.
- **Claude subagents** in the Agents list as a fold under their orchestrator; click one to read its conversation live (`mods/subagent-view`, hook in `claude/`).
- **Claude Code status line** (`claude/statusline.py`): model · folder (branch) · Contexto / 5h / Semana %, limits from Codenotch. `install.sh` links it and sets it in `~/.claude/settings.json` if none is set.
- **Cmd+J** jumps to the agent that needs you (newest first), else one that finished.
- **Context per agent** in the Agents list, subagents too (`mods/my-side/ctx.py`, fed by the status line).
- **Spaces** show changed files (`±3`); tabs show how long their agent has been working; inactive tabs are shorter.
- **Git** (`mods/my-git`): a strip above the sidebar footer shows the focused folder's branch, changed files and ↑push / ↓pull. Click it for the review dialog: each hunk has Aprovar / Pular (like `git add -p`), approved ones Desfazer; commit only what was approved (Material file icons, like Files; ✨ IA: `claude -p --model haiku` writes the message from the approved diff, in the repo's commit style), pull and push.
- **Sounds**: done is a soft Glass, needs-you is Funk twice (`claude/make-sounds.py`). Accent: VS Code blue in `settings.json`.
- **Token usage** in the tab bar (`mods/my-tabs`): focused session's context plus the plan's 5h/weekly limits (read from Codenotch).
- **Material Icon Theme** icons in the Files panel (`mods/my-files`). Clicking a file opens it in a tab on the main screen, not in the panel: images (SVG too) as a picture and JSON formatted (`mods/file-view`), Markdown and everything else (code, config, text) in nvim. Binary formats stay in the panel preview. Routing is in `mods/my-files/open.js`.
- Codenotch-like alert sounds (Glass when done, Funk when blocked).

## Where things are

- `mods/my-side`: `main.js` (sidebar), `spaces.js` (spaces list), `space-util.js` (places, repo names, core machines), `space-marks.js` (palette, avatars, status marks), `agents.js` (Agents list), `agent-util.js` (rank, titles, icons, chips, fold store), `trees.js` (git tree per agent, collision warning), `menus.js`, `ctx.py`.
- `mods/my-git`: `main.js` (strip and dialog), `gitlib.js` (status, branches, location), `diff.js` (hunk parsing), `fileicon.js`.
- `mods/my-new-menu`, `mods/my-worktree` (new-agent menu, worktree dialog), `mods/my-tabs`, `mods/my-files`, `mods/md-view`, `mods/subagent-view`.
- `claude/`: status line, subagent hook, sounds, usage library. Mods cannot import each other, so each mod keeps its own copy of any shared helper.

## To do

- [ ] Claude subagents still share their orchestrator's folder; they are not isolated per branch. (Not doable from Herdr: they run inside Claude Code. It has to come from Claude's side, e.g. `isolation: worktree` on the subagent definition.)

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
