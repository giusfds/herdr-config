# Mods: mapa por grupo

O Herdr só reconhece mods em `mods/<nome>/`, direto dentro de `mods/`. Pastas-mãe
com subpastas de mods não funcionam (testado: `no mod folder "grupo/mod"`), e os mods
se chamam pelo nome (`openOverlay({ mod: "my-side" })`, `mod.open`, layouts, `keys.json`).
Por isso o agrupamento é feito por **este mapa** e pelo **prefixo do nome**, não por pasta.

## Meus (clones e extensões pessoais, prefixo `my-`)

| Mod | O que é | Clone de |
|---|---|---|
| `my-side` | Sidebar: lista Spaces e lista Agents em árvore (projeto → branch → agente → subagentes), menu de botão direito | `sheet-side` |
| `my-branch-menu` | Diálogo do **+** do projeto: escolher branch (ou criar, a partir de outra) e o agente | novo |
| `my-worktree` | Diálogo de worktree com tarefa e nome de branch sugerido; abre a aba no space do repo | `worktree` |
| `my-new-menu` | Menu do **+** da barra de abas (agente na própria branch) | `new-menu` |
| `my-tabs` | Barra de abas com uso de tokens e tempo de trabalho | `sheet-tabs` |
| `my-git` | Faixa de git na sidebar e diálogo de revisão (hunks, commit, PR) | novo |
| `my-files` | Painel Files com ícones Material; abre arquivos na tela principal | `files` |

## Base do Herdr que os meus usam ou que os layouts padrão carregam

`sheet-side`, `sheet-tabs`, `sheet-pane`, `spaces`, `tabs`, `agents`, `pane`, `files`,
`worktree`, `new-menu`. Mantidos como estão para o Herdr poder atualizá-los.
O layout em uso (`layouts/mine.json`) chama `my-side`, `my-tabs`, `my-git`,
`my-files`, `sheet-pane`, `md-view`, `spaces`, `tabs` e `agents`.

## Peças compartilhadas (usadas por vários mods)

`workspace-chrome` (ícones e SVGs), `menu`, `confirm`, `prompt`, `picker`, `toast`,
`machine-add`, `help`, `peek`, `workspace-status`.

## Visualizadores

`file-view` (imagem/JSON), `md-view` (Markdown), `subagent-view` (conversa de subagente), `changes`.

## gitview (família, prefixo `gitview-`)

`gitview`, `gitview-agents`, `gitview-ask`, `gitview-diff`, `gitview-keys`,
`gitview-mark`, `gitview-sidebar`, `gitview-tab`, `gitview-tracing`.

## Layouts alternativos

`terminals-bar` e `terminals-pane` (layout `terminals`), `win98` (layout `win98`).

## Dentro de um mod

Mods grandes podem ter subpastas livres (importações relativas funcionam), por exemplo
`my-side/icons/` para os SVGs do menu de botão direito. Ícones próprios ficam no mod
que os usa; `workspace-chrome` é do Herdr e pode ser sobrescrito numa atualização.
