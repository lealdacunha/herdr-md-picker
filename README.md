# Markdown Picker

A [Herdr](https://herdr.dev) mod that replaces the picker: go to any tab, or search a markdown vault (a folder of `.md` notes) and open the note in nvim.

![Markdown Picker](preview.png)

## Features

- **Tabs by their live titles:** tabs show what the agent in them is working on, not just "2", and search matches those titles.
- **Vault search:** `Tab` switches to the vault. Notes match by name, then lines by content, through ripgrep as you type.
- **herdr-nvim integration:** `Enter` opens the note at that line in your tab's nvim through [herdr-nvim](https://github.com/ChmaraX/herdr-nvim). Without it, nvim opens in a new tab.
- **New tab, new space:** as in Herdr's own picker.

## Install

Needs [ripgrep](https://github.com/BurntSushi/ripgrep) (`brew install ripgrep`).

```sh
cp -R mods/md-picker ~/.config/herdr-app/mods/
```

Set your vault in `~/.config/herdr-app/mods/md-picker/config.json`:

```json
{
  "vault": "~/Notes",
  "exclude": []
}
```

Then set `"cmd-g": "mod.open:md-picker"` in the `global` section of `~/.config/herdr-app/keys.json`. To try it first, point `vault` at the `example-vault/` folder in this repo.

## Keys

| Keys | Action |
|---|---|
| type | Search |
| `↑` / `↓`, `Ctrl+N` / `Ctrl+P` | Move |
| `Enter` | Go to the tab, or open the note in nvim |
| `Tab` | Tabs / vault |
| `Ctrl+D` | Close the selected tab |
| `Esc` | Clear the search, then close |

`RECIPE.md` has the full details.
