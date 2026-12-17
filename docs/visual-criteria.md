# Visual criteria

This is a project rule: every interface change is checked against this criterion.

**The feeling.** A comfortable place to work: what you came to see takes up the screen, each control is where you expect it, and nothing moves unless you ask. In three words: **light, clear, coherent**.

Each principle comes with a question that is answered by looking at the screen and an example from the product that meets it.

## Composition principles

| # | Rule | Verification question | Example that meets it |
| --- | --- | --- | --- |
| 1 | **Content is the protagonist; controls recede.** Nothing with text covers what the center shows. | How many controls cover a card or a text in the center when it is framed? Goal: 0. | The corners of the map: legend, zoom, **Fit** and **Focus selection** in a small group at the top right, and what the map leaves out at the top left, over a band that the fit keeps free of cards. |
| 2 | **Each action lives in one place, by type.** On an object: on the object or in the inspector. Global: top bar menus. Tool and state: bottom bar. Nothing hanging off an edge. | What does this control act on? Is it in the place for that type? | **Open inspector** acts on the selected card's file and is a link inside that card's footer, to the left of the counts; nothing sticks out of the card's edge. |
| 3 | **Hierarchy by space and type, not by frame.** One family, Inter, and one monospace, JetBrains Mono, both shipped with the app; the monospace only for what is written in a file (its text, code and paths), and its italic only for emphasis written in a file. Four sizes (11, 12, 13, 15) and two weights (400 and 600); the text of a file at 13 px on a 20 px line, in reading and in editing. Outline only on fields and buttons. | How many type sizes and weights? Is any type below 11 px on the screen, counting zoom and screen scale? | The Structure: two type sizes (12 px for names and numbers; 11 px for the column header, classes and item counts) and two weights (bold only on folders, instructions and the observation count); rows have no outline, radius or shadow, and columns are separated by space. |
| 4 | **The same thing looks the same.** Tab, button, close, confirm, selected: one form each. | How many forms does the active tab have? And the text button? Goal: 1. | Forgetting a project: the same ×, with the same accessible name (“Forget project *name*…”), in every row of Home and in every project of **Open project**, and a single confirmation dialog for both: small, with **Cancel** in focus. |
| 5 | **Regular density, aligned edges.** Rows of a list have the same height; nothing cut off or touching. | How many row heights in the same list? Does any text touch another? Goal: 1 and 0. | The rows of Home have the height, the type and the number columns of the Structure rows: a single height (30 px; 24 px in a short window), also with 30 projects, and the × of each row entirely inside it. |
| 6 | **Short movement, where something changes place.** What changes place slides (120 to 240 ms); nothing jumps. | How many px did something that was already on screen move without a transition? Goal: 0. | The inspector slides in over 180 ms and out over 160 ms; the map of a new selection slides from the previous framing over 240 ms. With reduced motion, everything is immediate. |
| 7 | **One gesture changes one thing.** | How many regions changed with the click (bars, explorer, center, inspector, panel, tabs)? Goal: 1. | After a manual close, the first click on a map card selects it and frames it. A second click or **Open inspector** opens the file. If the layout hid the reader automatically, selecting a file restores it. |
| 8 | **Color says one thing; emphasis, once.** An alert is only color: the text or number already there takes the tone, with no icon. Inside the text of a file, color names the kind of what is written: one cool hue for names (keys and headings), one for literal text (strings, code, paths), the muted color for the marks of the syntax; warm hues are only for alerts and changes. | How many meanings does this hue have? How many emphases in the same stretch? Does any icon mark a tone? Goal: 1, 1 and 0. | The editor's status line, at the foot of the inspector: the sentence of a warning or a problem comes in the tone's color, with no icon or box, under a 1 px line. |
| 9 | **Each surface has a function the others do not.** Explorer: go to a place. Center: what is in the place. Inspector: one file. | How many names in the center are also in the explorer? Goal: only the current place. | Home is the list of projects and appears without the explorer, whose tree would repeat the same names; it only enters there if asked, and returns as it was when entering a project. |

## Forms that are ruled out

| Form | Instead |
| --- | --- |
| Box with a colored side border, for a warning, note or confirmation | The text in the tone's color, with no box; the window banner, for the whole screen; a dialog, to confirm |
| Badge, capsule or capsule button (“3” in a pill, “of this session”) | Discreet text (“Open · 3”); the standard button |
| Box inside a box | Space and a 1 px line |
| Repeated emphasis or fact (bold, color, icon and outline in the same stretch; “2 problems · 3 warnings” next to a colored “5”) | Once |
| Icon beside a label that already says everything; alert icon (triangle, “i” in a circle) to mark a tone | Icon only where it distinguishes a class or replaces the text; the tone, by color only |
| Grid of equal cards, with no data | List with columns |
| Gradient, blur, shadow or halo to draw attention | Plain background |
| Sentence that explains the screen | The title and the columns explain |

## Where a new control goes

1. Does it need to exist? Does a click on the object, a shortcut or a menu item already do it?
2. What does it act on? Object: on the object or in the inspector. App: top bar menu. Scan: bottom bar. Preference: end of the More menu.
3. How often? Every session: in view. Rare: menu.
4. Is there already a control with this form? Use the same one; a new form only in place of an old one.
5. In the chosen place, does it cover content or break the line at 749×396? Then it goes to the margin, the header or the inspector.
6. Does it change more than one region? Split it, or chain it with movement.
7. Can it be undone? Yes: do it at once and offer the way back in the notices line. No: confirmation dialog.

## What this criterion is not

- It is not visual identity: palette and brand are in `SPECS.md` §3, “Visual identity”, and in `src/brand.css`.
- It does not repeat the text rules or the anti-patterns (`SPECS.md` §3, “Fixed interface text” and “Anti-patterns”), nor replace the contrast and click-target tests. It deals with composition: where each thing goes, in what form, and how it changes.
