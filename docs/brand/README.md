# Logo

**A week drawn as a clock face, with today jumped out of line.** Seven segments make the ring of a clock; one of them,
in orange, will not stay in its place until you deal with it. That is the app in one sentence: a calendar whose days ring.

![The three concepts at four sizes, on white and on black](concepts/comparison.png)

## How it was chosen

The process follows the [logo-design skill](https://github.com/kaankiziltug/logo-design-skill) (MIT): brief, one-sentence
concepts, three built in black first, tests at 16 px and in one color, then a choice. Nothing from that repository is
copied here. It asks to stop for the owner's pick; the owner asked for the pick to be made, so it was.

**Brief.** An alarm you must answer, on a calendar, for building habits. Insistent, calm, honest, plain. The interface is
black and white. Clichés to stay away from: the clock with two bells, the notification bell, the calendar page with
rings, the check mark.

| | A. Week clock | B. Ringing day | C. Bell and day |
| --- | --- | --- | --- |
| Idea | Seven days as a clock; today jumped out | A calendar day sending out rings | An upturned U (unskippable) with a day as the clapper |
| Kind | Abstract | Pictorial | Letterform |
| Clock and calendar at once | Yes | Day only | Bell only |
| At 16 px | Needs a small cut | Good | Good |
| One color | Works, the jump carries it | Works | Works |
| Too close to something known | No | Yes: reads as the RSS or contactless sign | Partly: every reminder app has a bell |
| Gives the rest of the app something | Yes: progress rings, week strips, the jump as a movement | A little | Little |

**A** says both halves of the product, belongs to nobody else we could find in the skill's library of 1,400 marks, and its
parts carry on into the app: a day is a segment, a done day fills, a ringing one jumps out. B is the best looking square
but people already know that sign as something else. C is solid and generic.

Its weakness is small sizes, so there are two cuts. Up to 24 px (tray, favicon, status bar) the six quiet days join into
one arc and only today stays apart.

No trademark search was done. Do one before selling anything under this mark.

## Files

`node scripts/generate-icons.mjs` holds the geometry and writes everything, the icons of all platforms included. Change
it there, never in the outputs.

- `mark.svg`, `mark-on-dark.svg`, `mark-one-color.svg`: the full cut
- `mark-small.svg`: 24 px and below
- `app-tile.svg`: the app icon
- `concepts/`: the three concepts as they were compared

## Use

- Ink `#0A0A0A`, paper `#FAFAFA`, orange `#F2670A`. The orange is for today and for what rings, nothing else.
- Keep free space around the mark of at least the width of its ring.
- Do not turn it, close the gap, or color another segment.
