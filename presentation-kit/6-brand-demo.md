# Brand guidelines: demonstration script (about four minutes)

Fictional brand: **Tidewell**, a refill-station company. Every file is in `dist/samples/brand/` and is uploaded through the ordinary file pickers.

| File | What it is |
| --- | --- |
| `tidewell-DESIGN.md` | The approved brand guide, in Google's DESIGN.md format (colours, typography, voice, terminology, logo, layout) |
| `tidewell-logo.png` | The approved logo |
| `product-facts.txt` | The approved facts for the factual check ("Refill Week 3–9 March", "$4/month") |
| `launch-notes.txt` | A draft with four deliberate problems: "Tide Well", "revolutionary … cheapest … fountains", "customer", and "$5 per month" |
| `poster-correct.png` | Correctly branded. **It must raise nothing.** |
| `poster-wrong-logo.png` | A different logo (green hexagon "W"), otherwise approved colours |
| `poster-wrong-accent.png` | Correct logo, but a purple accent that is not in the palette |

Needs the local server (`npm start`) and both keys.

**1 · What makes you, you? (one minute)**
- **Do:** sidebar **Brand guidelines**. **Say:** "Pip starts from a reference for how my brand looks and sounds."
- **Do:** drop `tidewell-DESIGN.md` and `tidewell-logo.png` on **Upload a brand guide**.
- **Point at:** the note "DESIGN.md parser: 4 colours and 2 typography tokens". **Say:** "Google's DESIGN.md parser read the colours and fonts. No AI was involved in that. OpenAI read only the prose rules, and each term it lists is checked to be in my document word for word."
- **Point at:** "Draft … not approved yet". **Do:** press **Save approved guidelines**. Nothing is used until this.

**2 · Run the audit with the brand selected (one minute)**
- **Do:** **New audit**. Reference: `product-facts.txt`. Brand guidelines dropdown: **Tidewell · revision 1** (it is optional). Content: `launch-notes.txt` and the three posters. **Run preflight**.
- **Point at:** the milestones **Inspecting brand identity**, **Measuring brand colours**, **Reviewing brand language**: each one is a real request that is really running. Pip looks around while Gemini inspects the images.

**3 · Read the verdict, then the evidence (two minutes)**
- **Point at:** **Not ready to publish**, with rows for Brand identity · Gemini, Brand colours · measured, Brand language · rules and OpenAI.
- **Do:** tab **Brand consistency**.
- **Point at:** **A different logo is used** on `poster-wrong-logo.png`: approved logo and found logo side by side, tagged **AI-assisted**, and **Needs review**. **Say:** "Gemini compared the images. It does not decide: a person does."
- **Point at:** **Colour not in the approved palette** on `poster-wrong-accent.png`: the highlighted regions on the poster and the measured **#8E24AA, 2.4% of the image**. **Say:** "This one is not AI. The colour was measured from the pixels and compared with the approved palette, and the tag says so."
- **Point at:** **Name written differently**, **Prohibited phrase**, **Terminology** on the notes: exact rule checks, "no model took part". "Customer" is the OpenAI-assisted one, labelled.
- **Say:** "Nothing was reported on the correctly branded poster. No false alarm."
- **Point at:** the factual tab: "$5 per month" against the approved "$4".

**4 · Fix it and re-verify (30 seconds)**
- **Do:** open the purple poster finding, **Replace asset & re-check**, choose `poster-correct.png`. **Point at:** the colour finding gone and the open count dropping; the originals on disk were never touched.
- **Do (optional):** **Brand guidelines** → **Edit**, change a rule, **Save**. **Say:** "That is revision 2. Decisions I made under revision 1 are withdrawn and the checks run again."

## What not to claim
- Fonts: "Pip cannot identify a typeface from a picture. Fonts you list are kept as guideline text and are not checked; any remark about type style is labelled **unconfirmed**."
- PDFs and decks: "Logo and colour are inspected in image files. A PDF or deck is not rendered for brand inspection and the readiness panel says so."
- Import from a website is not built.
