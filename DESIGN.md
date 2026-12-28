# Design

Read this before changing the website. The values live in `apps/web/src/styles.css`, and this file says what they are for. Change both together.

## Direction

A core sample. A geologist lays a drilled core out in one long line, reads it from left to right and paints the break. The website does that with a file: every picture is a real file, drawn from its first byte to its last.

- It should feel exact, calm and physical. It should not feel like a dashboard, a manual or a landing page template.
- The signature is the strip: full width, tall, with a line you can drag. The rows under it change as you do.
- The first page is one map read downwards: the break, what each side holds, the evidence, more files, then your own file.

## Colour

| Token | Value | Role |
| --- | --- | --- |
| `--ink` | `#0f2a2e` | Text, kept writes, the dark ground of the header, hero and terminal |
| `--bg`, `--paper` | `#eef2f1`, `#fbfcfb` | Page and raised surfaces |
| `--muted`, `--line` | `#3c5558`, `#b4c4c2` | Second text, rules |
| `--stop` | `#c2410c`, on dark `#ff6b2c` | The break, and nothing that is fine. Also the underline of links |
| `--blue`, `--blue-soft` | `#2456c7`, `#c9d6f2`, on dark `#7fa4ff` | Still readable after the break, and focus rings |
| `--grey` | `#8aa3a1` | Left from earlier use |

Height repeats what colour says: a damaged write is taller than a kept one, a readable one is shorter.

## Type

Schibsted Grotesk for everything, drawn for a news publisher and clear at both ends of the scale. Martian Mono only for code, bytes and terminal output. Sentence case, no letter-spaced labels above headings. First-page headings go up to 4.5rem, other pages up to 2.5rem, body 1.0625rem.

## Layout

Content is 70rem wide at most. The strip and the dark grounds use the full width. Corners are 4px on controls and 6px on the drop zone and code. No shadows. No grids of equal cards. One column below 48rem.

## Motion

Buttons press in within 80ms and spring back. Colours change over 200ms. Found rows fade in. Nothing moves on its own, and reduced motion keeps the colour changes only. The slider follows the pointer without delay.

## Words

Say what the file shows. Every number on the page comes from the sample files or from `npm run proof`. No quotes, users or logos that don't exist. Limits get one sentence on the first page and their own page at `/limits`.

## Allowed on purpose

The second line of the main heading is orange, because it names the break. The dark ground with an orange accent belongs to the core tray and its paint.
