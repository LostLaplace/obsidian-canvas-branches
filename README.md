# Canvas Branches

Build a mind map on a standard Obsidian canvas. Press **Tab** to add a child, **Enter** to add a sibling, and use the **arrow keys** to move between cards. Drag a parent to move the whole branch.

## Install on desktop

Requires Obsidian 1.15.1 or later with the Canvas core plugin enabled.

1. Create `.obsidian/plugins/canvas-branches/` inside your vault.
2. Copy `main.js`, `manifest.json`, and `styles.css` into that folder.
3. Reload Obsidian and enable **Canvas Branches** under **Settings → Community plugins**.

If you use Canvas Mindmap, disable it first to avoid overlapping shortcuts. Advanced Canvas is optional.

## Try it on a blank canvas

Press **Enter** to create a central topic. Type a title and press **Esc**. Add a child with **Tab**, type its label and press **Esc** again. Press **M** to see the hierarchy in color.

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Add a child while typing | ⌘ Enter | Ctrl Enter |
| Add a sibling while typing | ⇧ ⌘ Enter | Ctrl Shift Enter |
| Edit the selected text card | ⌘ E or F2 | Ctrl E or F2 |
| Move a branch | Shift + arrows | Shift + arrows |
| Drag one card on its own | ⌘ drag | Ctrl drag |
| Select the branch | B | B |
| Arrange a branch once | T | T |
| Toggle automatic layout | A | A |
| Toggle Mind Map mode | M | M |
| Toggle comment styling | C | C |
| Add a connected comment | Shift C | Shift C |

New trees grow to both sides by default. Moving a sub-branch by hand switches its tree to free-form layout. Press **A** to resume automatic layout.

In Mind Map mode, paste a screenshot with a text card selected to connect it as a file card. Paste while editing to embed it in Markdown. Both use the vault’s attachment settings.

## What gets saved

Map colors and flexible arrows are display preferences. Manual colors and saved connector sides remain intact. The plugin remembers which canvases use Mind Map mode in its local settings. Layout and comment presets add metadata to the affected cards. Card positions, dimensions, text, and attachments use standard Canvas fields.

## Development

The plugin runs directly from `main.js` without a build step. Run `node --test branches.test.cjs` to test the layout and routing logic.

Tested on macOS with Obsidian 1.15.1. The plugin uses internal Canvas methods that can change between Obsidian versions. After upgrading, check dragging, reconnecting arrows, pasting images, undo, and reopening a disposable canvas.
