# Markdown Picker

A replacement for Herdr's Go-to picker. One centred window lists every tab by the label the tab strip shows (an agent's live title, not "2"), with new tab and new space at the end; `Tab` switches to a markdown vault, where notes match by name and lines by content, and `Enter` opens the note at that line in the tab's nvim through herdr-nvim.

![Markdown Picker](preview.png)

## What you see

A window 640px wide, centred, on `popover` with Herdr's window frame. Three parts top to bottom:

- **Header**, 40px, a `border` line below, 14px text: "Go to" in 15px semibold `foreground`; the two modes as words with counts, `tabs 20` and `vault 662` (the shown one `foreground`, the other `dim`, both clickable); then the search input filling the rest at 15.5px; in vault mode a small spinner while a content search runs.
- **List**, a fixed 408px tall whatever the results (the window never changes size or moves). Rows 34px, 15.5px text, 6px margin each side, rounded 6px, the selected one on `selected`. Group headings 27px, 12.5px `dim`, with a count after them at 60% opacity.
- **Footer**, 36px, a `border` line above, 13.5px: key hints, the key in `muted` and the word in `dim`: `↑/↓ move`, `⏎ go` (vault: `⏎ open in nvim`), `tab vault` (vault: `tab tabs`), `^d close tab` (tabs only), and at the right `esc close` (`esc clear` while there's a search).

**Tabs mode** (opens here, on the current tab): spaces as headings (red when one needs you), spaces with an agent running first and blocked ones before the rest; quiet spaces folded under an "earlier: N quiet spaces ▾" row. A tab row: a status mark in a 16px column (spinner working, `●` blocked/done in their color, `○` idle, `·` no agent), its label (semibold for the current tab), "needs you" / "finished" in `blocked` / `done`, and at the right the agents' program names at 13px `dim`. Last rows: `+ new tab`, `+ new space`, and `+ new space on <machine>` per connected machine.

**Vault mode**: empty search shows "662 notes · type to search names and contents". With a search: a **Notes** group (`▤`, the note's name without `.md`, its folder in `dim`), at most 30; then a **Lines** group (`›`, the line trimmed so the match shows, `name:line` in `dim` at the right), at most 50, three per note. "Nothing found" when neither matches; errors (no rg, bad config) in `blocked`.

## How it behaves

- Typing filters at once. Tabs mode matches the space name, the tab's label and stored name, and its agents' program names; a search unfolds the quiet spaces.
- Vault note names: every word of the search must be in the path; a word at the start of the note's name scores 4, inside the name 3, elsewhere in the path 1; ties go to the shorter path.
- Vault lines: ripgrep with `--fixed-strings --smart-case`, from 2 characters, 150ms after the last keystroke; an older search's answer is dropped.
- `↑`/`↓` or `Ctrl+N`/`Ctrl+P` move and wrap; the wheel scrolls and the selection follows it. `Enter` or a click goes: select the tab, open the earlier group, `tab.new`, `space.new {machine}`, or open the note.
- Opening a note runs `herdr-nvim open --tab <tab> --space <space> <file>:<line>` for the tab that was focused when the picker opened; without herdr-nvim, `tab.new` with `nvim +<line> <file>`. A failure shows a "Couldn't open in nvim" toast.
- `Tab` switches mode (the search stays). `Ctrl+D` closes the selected tab. `Esc` clears the search, then closes. Opening it again (`Cmd+G`) closes it.

## Built from

- `mods/md-picker/`: `main.js` the window, `vault.js` the config, listing and search, `mod.json` (`"overlay": { "kind": "window", "width": 640 }`, a palette entry), `config.json` (`vault`, `exclude`).
- `keys.json`: `"cmd-g": "mod.open:md-picker"`.
- `herdr`: `spaces()`, `agents()`, `panes()` (the tab's lead pane for its label), `terminals()` (sub-agent counts), `focused()`, `hc(["machine","ls","--json"])`, `exec` (rg, herdr-nvim), `readTextFile`, `notify`, `run` (`tab.select`, `tab.new`, `space.new`, `tab.close`), `closeOverlay`.
- rg: `--files -g *.md -g !.obsidian/** -g !.trash/**` plus `!<dir>/**` per exclude, run once when the picker opens; content search adds `--null --line-number --max-count 3 --max-columns 300 --max-columns-preview`. Tried as `rg`, then `/opt/homebrew/bin/rg`, then `/usr/local/bin/rg`.
- Icons from Herdr's own mods: `mods/workspace-chrome/spinner.svg`.

## Watch out

- **A window, not a dialog.** Herdr closes a dialog on Esc before the mod sees the key, so Esc couldn't clear the search. A window gets Esc, but it is dragged by any press the mod doesn't stop: the root stops left presses. A window doesn't close on a click outside.
- **Start the open before closing.** Closing the window cancels the copy's pending tasks; a program `exec` already started keeps running. Close after starting herdr-nvim, or nothing opens.
- **ripgrep needs a path** when stdin isn't a terminal: pass `.` with the vault as `cwd`, or it reads stdin and finds nothing.
- **The tab label** follows the tab strip's rule: a tab Herdr named (unnamed, or after its program) shows its agent's title with any leading status glyph stripped; a name the person gave stays; a path or `user@host` title doesn't count.
- The list is a strip of absolutely placed rows inside the fixed height, so long lists scroll without the window growing.

## Done when

- `Cmd+G` opens the window centred on the current tab, and it keeps its size while typing and switching modes.
- Unnamed agent tabs show the agent's title, and searching a word of that title finds them.
- `Tab` shows the vault; typing a word lists matching notes and lines; `Enter` on a line opens nvim at that line in the tab's nvim pane.
- `Esc` with a search clears it; `Esc` again closes.
- `+ new tab` and `+ new space` work; `Ctrl+D` closes the selected tab.
- `herdr-app check mods/md-picker` passes.
