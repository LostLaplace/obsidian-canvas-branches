# Canvas Branches

Turn any standard Obsidian canvas into a fast, keyboard-first mind map — without leaving `.canvas` files behind or fighting an opinionated layout.

Press **Tab** to branch out a child, **Enter** to add a sibling, and move around with the **arrow keys**. Drag any card to move its whole branch, press **M** for depth-based colors, and let arrows re-route naturally as your ideas move.

![Canvas Branches demo](assets/demo.webp)

## What makes it feel nice to use

- **Keyboard-first flow** — Add children (`Tab`), add siblings (`Enter`), hop across cards with the arrow keys, tap `Space` to keep typing, and hit `Esc` to step back out. Accidental empty cards remove themselves automatically on `Esc`.
- **Auto-layout when you want it, free-form when you don't** — New trees grow balanced to both sides automatically. Drag any sub-branch by hand and that tree switches smoothly to free-form; press `A` anytime to resume auto-layout, or `T` to fit cards to their text and tidy a branch once.
- **Compact, auto-fitting cards** — Cards grow and shrink to fit your text as you type, and wrap cleanly up to 480 px so short ideas stay crisp instead of turning into giant boxes.
- **Flexible arrows** — Connectors follow the facing sides of cards as you drag branches around, without overwriting the saved sides in your `.canvas` file.
- **View-only Mind Map mode (`M`)** — Toggle clean depth colors for cards and arrows on any canvas while keeping your manual colors, Markdown formatting, and file cards intact.
- **Comments & pasted screenshots** — Press `C` to restyle a card as a lightweight italic comment (or `⇧ C` to attach a new one). In Mind Map mode, paste a screenshot onto a selected text card to attach it directly as a connected file card.
- **Built-in shortcut bar** — A subtle bar below the canvas title shows available shortcuts and highlights editing keys while you type (toggleable in Settings).

## Try it in 30 seconds

Open a blank canvas and give this a spin:

1. Press **Enter** to drop a central topic, type a title, and press **Esc**.
2. Press **Tab** to add a child, type a label, and press **Esc**.
3. Press **Enter** to add a sibling right next to it, or **⌘ Enter** / **Ctrl Enter** to keep branching without leaving the editor.
4. Press **M** to switch on Mind Map depth colors, and drag a parent card to move its whole branch together.

## Shortcuts

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Add a child card | `Tab` | `Tab` |
| Add a sibling (or a central card on a blank canvas) | `Enter` | `Enter` |
| Add a child while typing | `⌘ Enter` | `Ctrl Enter` |
| Add a sibling while typing | `⇧ ⌘ Enter` | `Ctrl Shift Enter` |
| Finish editing (cleans up empty draft cards) | `Esc` | `Esc` |
| Keep typing in the selected card | `Space`, `⌘ E`, or `F2` | `Space`, `Ctrl E`, or `F2` |
| Navigate between cards | `← ↑ ↓ →` | `← ↑ ↓ →` |
| Move the selected branch | `Shift` + arrows | `Shift` + arrows |
| Drag a single card on its own | `⌘` drag | `Ctrl` drag |
| Select a card and its descendants | `B` | `B` |
| Fit cards to their text and tidy the branch once | `T` | `T` |
| Toggle automatic layout for the tree | `A` | `A` |
| Switch the tree between one side and balanced on both sides | `S` | `S` |
| Toggle Mind Map mode (depth colors + image paste) | `M` | `M` |
| Toggle comment styling on a card | `C` | `C` |
| Attach a new connected comment | `⇧ C` | `Shift C` |
| Attach a pasted screenshot (in Mind Map mode) | `⌘ V` | `Ctrl V` |

> **Tip:** Tap `Space` to edit the selected card, or hold `Space` and drag to pan the canvas as usual. Want your own keybindings? Turn off **Canvas shortcuts** in plugin settings and bind any action under **Settings → Hotkeys → Canvas Branches**.

## Installation

Canvas Branches is a **desktop-only** plugin requiring **Obsidian 1.15.1** or later with the **Canvas** core plugin enabled.

### Install with BRAT (recommended for now)

1. Install and enable the [BRAT](https://obsidian.md/plugins?id=obsidian42-brat) community plugin.
2. Open **Settings → BRAT → Add beta plugin**.
3. Paste `Max-Jesch/obsidian-canvas-branches` and click **Add plugin**.
4. Enable **Canvas Branches** under **Settings → Community plugins**.

### Manual install

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/Max-Jesch/obsidian-canvas-branches/releases/latest) (or copy them from this repository).
2. Place them in `.obsidian/plugins/canvas-branches/` inside your vault.
3. Reload Obsidian and enable **Canvas Branches** under **Settings → Community plugins**.

> **Compatibility note:** If you currently use *Canvas Mindmap*, disable it first so its shortcuts don't overlap. *Advanced Canvas* is optional and works alongside it.

## Your canvases stay plain `.canvas` files

Canvas Branches is designed to be safe to try and easy to leave:

- **Mind Map colors** and **flexible arrows** are display-only preferences — manual card colors and saved connector sides are never overwritten.
- The plugin stores which canvases use Mind Map mode in its own local settings (`data.json`).
- Automatic layout and comment presets add small metadata flags to the affected cards, while positions, dimensions, text, and attachments all use standard Canvas fields.
- In Mind Map mode, pasting a screenshot onto a selected text card uses your vault's normal attachment folder; pasting while editing a card embeds it inline as Markdown.

## Feedback & development

This plugin is still evolving — if you run into an edge case, have a workflow idea, or notice something feeling off in your vault, please open an issue. Early feedback is very welcome.

The plugin runs directly from `main.js` with no build step. Run the layout and routing tests with:

```bash
node --test branches.test.cjs
```

Tested on macOS with Obsidian 1.15.1. Because the plugin hooks into internal Canvas methods that can shift between Obsidian releases, it's a good habit after an Obsidian update to check dragging, reconnecting arrows, pasting images, undo, and reopening on a disposable canvas.
