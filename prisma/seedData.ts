export interface SeedBook {
  id: string;
  slug: string;
  coverId: string;
  title: string;
  authorName: string;
  authorSlug: string;
  authorBio: string;
  category: 'Layout' | 'Posters' | 'Branding' | 'Typography';
  pages: number;
  year: number;
  scoreTenths: number;
  coverColor: string;
  spineColor: string;
  endpaperColor: string;
  baseTilt: number;
  note: string;
  pricesMinor: {
    ebook: number;
    paperback: number;
    hardcover: number;
  };
  saleEbookMinor?: number;
  stock: {
    paperback: number;
    hardcover: number;
  };
  samples: [string, string, string];
}

export const coverUrl = (coverId: string, w = 900) => {
  const png = `https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_${coverId}.png`;
  return `https://images.higgs.ai/?default=1&output=webp&url=${encodeURIComponent(png)}&w=${w}&q=85`;
};

export const SEED_BOOKS: SeedBook[] = [
  {
    id: 'book-grid',
    slug: 'grid-ines-vahl',
    coverId: '20261121_033327_214ed3f3-b77e-440f-aba1-a8f6bfef39e1',
    title: 'GRID',
    authorName: 'Ines Vahl',
    authorSlug: 'ines-vahl',
    authorBio: 'Editorial architect and former Swiss railway timetable typographer based in Basel.',
    category: 'Layout',
    pages: 248,
    year: 2023,
    scoreTenths: 49,
    coverColor: '#ecebe6',
    spineColor: '#cfccc4',
    endpaperColor: '#1a1a1a',
    baseTilt: -16,
    note: 'The modular grid explained without dogma: 60 real layouts rebuilt column by column, from timetables to museum walls.',
    pricesMinor: { ebook: 149900, paperback: 219900, hardcover: 299900 },
    stock: { paperback: 24, hardcover: 14 },
    samples: [
      'Chapter 1 · Why Measure Comes Before Style\n\nA grid is not a cage; it is an agreement between page and eye. Before choosing a typeface, ask how quickly a reader needs to scan, compare, and return to their place.\n\nIn sixty documented systems—from 1962 departure boards in Zurich to contemporary exhibition catalogues—the underlying ratio decides the calmness of every decision that follows.',
      'Modular Subdivisions\n\nDivide a sheet into twelve equal vertical tracks and you gain halves, thirds, quarters, and sixths without touching a calculator. Pair those columns with horizontal flowlines spaced to your baseline leading, and every photograph finds an exact resting edge.\n\nNotice how whitespace ceases to feel empty once its boundaries align with text columns.',
      'Breaking With Purpose\n\nOnce a reader trusts the rhythm of the spread, a single element crossing two gutters commands immediate attention. The exception only carries weight because the structure around it holds steady.\n\nIn the full volume, we reconstruct all sixty layouts layer by layer with exact proportions and margins.'
    ]
  },
  {
    id: 'book-loud',
    slug: 'loud-marco-teller',
    coverId: '20261121_033326_84bf819c-5088-4118-894d-254c41530560',
    title: 'LOUD',
    authorName: 'Marco Teller',
    authorSlug: 'marco-teller',
    authorBio: 'Poster maker, printmaker, and studio director working between Milan and Rotterdam.',
    category: 'Posters',
    pages: 192,
    year: 2024,
    scoreTenths: 47,
    coverColor: '#f26b1d',
    spineColor: '#c9520f',
    endpaperColor: '#141414',
    baseTilt: 12,
    note: 'Posters that refuse to whisper. A field guide to scale, contrast and the courage to crop.',
    pricesMinor: { ebook: 129900, paperback: 189900, hardcover: 259900 },
    saleEbookMinor: 109900,
    stock: { paperback: 18, hardcover: 10 },
    samples: [
      '01 · Five Metres Away\n\nA poster is read while walking, not seated at a desk. If the headline does not stop a stranger across the street, no clever subcopy will rescue it.\n\nStart at ten times the scale you think is polite, then crop off the edges until the letterforms become architecture.',
      'Contrast Is Economy\n\nTwo colours printed at full saturation hit harder than six gradients competing for attention. Warm vermilion on raw newsprint, stark black ink pushed to the trim line—constraint forces clarity.\n\nWhen every centimetre works, small supporting dates sit cleanly at the margin without clutter.',
      'The Edge As A Knife\n\nLetting a letter bleed off the top trim creates tension the eye wants to finish. The brain completes the curve of an O or the stem of a D faster than a neat centred box.\n\nContinue in the full edition for 90 annotated silkscreen and offset case studies.'
    ]
  },
  {
    id: 'book-rules-of-marks',
    slug: 'rules-of-marks-juno-okafor',
    coverId: '20261121_033326_08a6f155-e502-4d1d-95a6-60b7769e8b67',
    title: 'Rules of Marks',
    authorName: 'Juno Okafor',
    authorSlug: 'juno-okafor',
    authorBio: 'Identity designer and symbol historian researching geometric marks across Lagos and London.',
    category: 'Branding',
    pages: 212,
    year: 2024,
    scoreTenths: 48,
    coverColor: '#efe6d4',
    spineColor: '#1f4fd6',
    endpaperColor: '#f26b1d',
    baseTilt: -8,
    note: 'How a circle becomes a company. Logos, symbols and the quiet grammar that makes a mark feel inevitable.',
    pricesMinor: { ebook: 139900, paperback: 204900, hardcover: 279900 },
    stock: { paperback: 20, hardcover: 12 },
    samples: [
      'The Geometry of Recognition\n\nA memorable symbol survives three brutal tests: embroidered on a cap at twelve millimetres, carved into stone, and sketched from memory on a napkin.\n\nComplexity is easy to add during a presentation; inevitability only arrives when nothing more can be subtracted.',
      'Optical Corrections\n\nA mathematically equal triangle and circle placed side by side look unbalanced. True marks honour the eye over the ruler—overshooting curves, opening acute ink traps, and weighting strokes so shapes sit as equals.',
      'Systems Over Singletons\n\nToday a mark lives inside avatars, loading spinners, and packing tape. Designing the rulebook around the symbol matters as much as the symbol itself.\n\nThe remaining chapters unpack construction grids, wordmark pairings, and colour grammar.'
    ]
  },
  {
    id: 'book-shaping-identity',
    slug: 'shaping-identity-elena-marsh',
    coverId: '20261121_033326_c5a053e3-7715-4568-9125-10dbe94553a2',
    title: 'Shaping Identity',
    authorName: 'Elena Marsh',
    authorSlug: 'elena-marsh',
    authorBio: 'Partner at Northbound Studio, advising cultural institutions and independent publishers.',
    category: 'Branding',
    pages: 304,
    year: 2022,
    scoreTenths: 49,
    coverColor: '#1f4a3a',
    spineColor: '#163629',
    endpaperColor: '#efe6d4',
    baseTilt: 15,
    note: 'Identity systems as places people want to belong to — with case files from twelve studios.',
    pricesMinor: { ebook: 179900, paperback: 259900, hardcover: 349900 },
    stock: { paperback: 15, hardcover: 9 },
    samples: [
      'Belonging Before Decoration\n\nGreat identity systems behave like architecture: they tell you where the door is, set the temperature of the room, and remain welcoming long after the launch party ends.\n\nAcross twelve candid studio case files, founders share what survived contact with real teams.',
      'Voice, Material, Motion\n\nTypography and colour are only two instruments. How a receipt is worded, how a cardboard box opens, and how a menu transitions carry equal cultural weight.\n\nCoherence does not mean uniformity; it means every piece shares a recognizable accent.',
      'Living Guidelines\n\nStatic PDF brand books gather dust because nobody checks page 48 before shipping a post. Replace rigid bans with clear examples and reusable templates.\n\nRead the full book to inspect all twelve studio archives and pitch decks.'
    ]
  },
  {
    id: 'book-make-it-matter',
    slug: 'make-it-matter-theo-brandt',
    coverId: '20261121_033326_55f0fe07-e4ee-4593-9f95-048d16d00ff6',
    title: 'Make it Matter',
    authorName: 'Theo Brandt',
    authorSlug: 'theo-brandt',
    authorBio: 'Type designer and civic wayfinding researcher teaching in Berlin.',
    category: 'Typography',
    pages: 176,
    year: 2025,
    scoreTenths: 46,
    coverColor: '#c9b8ee',
    spineColor: '#a995d8',
    endpaperColor: '#f7d23e',
    baseTilt: -13,
    note: 'Short essays on type that does a job: signage, protest, packaging and the kindness of legibility.',
    pricesMinor: { ebook: 99900, paperback: 159900, hardcover: 219900 },
    stock: { paperback: 30, hardcover: 16 },
    samples: [
      'Legibility As Hospitality\n\nEvery time a train sign is clear in the rain or a medicine label separates milligrams from warnings cleanly, typography performs a quiet act of care.\n\nUtility is not the enemy of warmth; the best working letterforms carry human pulse in their terminals.',
      'Letters In The Street\n\nFrom hand-painted shop shutters to stencil banners, vernacular lettering solves urgent communication problems with whatever brush is at hand.\n\nStudying street type keeps studio typography honest and grounded in physical proportion.',
      'Micro-Typography At Scale\n\nTracking capitals slightly open, choosing tabular numerals for tables, and respecting contrast turn dense information into effortless reading.\n\nUnlock the full essay collection to explore twenty civic case studies.'
    ]
  },
  {
    id: 'book-type-weather',
    slug: 'type-weather-ada-kowal',
    coverId: '20261121_033326_6b08a110-3b3e-4ec5-bc4b-c74529c150d5',
    title: 'Type Weather',
    authorName: 'Ada Kowal',
    authorSlug: 'ada-kowal',
    authorBio: 'Typographer, critic, and curator of historical type specimens in Warsaw.',
    category: 'Typography',
    pages: 228,
    year: 2024,
    scoreTenths: 48,
    coverColor: '#1d4fd6',
    spineColor: '#153ba3',
    endpaperColor: '#f4f1ea',
    baseTilt: 9,
    note: 'Why some letters feel cold and others warm. A mood atlas of 400 typefaces, sorted by climate.',
    pricesMinor: { ebook: 149900, paperback: 219900, hardcover: 299900 },
    stock: { paperback: 22, hardcover: 11 },
    samples: [
      'A Climate System For Type\n\nDesigners rarely pick typefaces by century alone—we pick them by temperature. Some grotesks feel like alpine glass; some old-style serifs feel like wool and woodsmoke.\n\nThis atlas sorts four hundred typefaces across twelve atmospheric zones.',
      'Axis Of Tension\n\nHigh stroke contrast and razor hairlines create dry formality. Low contrast, open counters, and generous x-heights invite conversation.\n\nComparing specimens at identical sizes reveals how subtle curve tension shifts the emotional weather of a paragraph.',
      'Pairing Contrasting Climates\n\nJust as cool air sharpens a warm room, pairing a crisp condensed sans with a soft editorial serif creates immediate depth.\n\nExplore the full specimen atlas with side-by-side optical settings.'
    ]
  },
  {
    id: 'book-small-ideas-big-change',
    slug: 'small-ideas-big-change-rui-sato',
    coverId: '20261121_033327_682c9cb0-53ec-4295-be49-f580b5c227df',
    title: 'Small Ideas, Big Change',
    authorName: 'Rui Sato',
    authorSlug: 'rui-sato',
    authorBio: 'Creative director and educator known for compact visual manifestos in Tokyo.',
    category: 'Posters',
    pages: 160,
    year: 2023,
    scoreTenths: 45,
    coverColor: '#f0491f',
    spineColor: '#c23612',
    endpaperColor: '#141414',
    baseTilt: -18,
    note: 'One idea per page. A pocket manifesto for designers who want to move people, not pixels.',
    pricesMinor: { ebook: 89900, paperback: 144900, hardcover: 199900 },
    stock: { paperback: 3, hardcover: 0 }, // showcases low-stock & out-of-stock states!
    samples: [
      'Idea 01 · Subtract Until It Hurts\n\nWhen a layout feels noisy, resist adding another rule or badge. Remove one element every five minutes until the core message stands on its own.\n\nA poster has three seconds to earn a glance; spend every pixel on one sharp point.',
      'Idea 02 · Sketch With Scissors\n\nCut paper shapes before opening vector software. Physical scale reveals proportions and balance that zooming at 400% hides.\n\nIf a silhouette works at thumb size, it will sing on a billboard.',
      'Idea 03 · Design For Memory\n\nPeople rarely recall exact hex codes, but they remember how an image made them pause.\n\nContinue through all eighty pocket principles in the complete edition.'
    ]
  },
  {
    id: 'book-quiet-systems',
    slug: 'quiet-systems-noor-haddad',
    coverId: '20261121_033326_a0acd858-b948-4dfc-ab4e-1c231920b1d3',
    title: 'Quiet Systems',
    authorName: 'Noor Haddad',
    authorSlug: 'noor-haddad',
    authorBio: 'Digital product designer and bookmaker focused on calm interfaces and typography.',
    category: 'Layout',
    pages: 196,
    year: 2022,
    scoreTenths: 47,
    coverColor: '#b9b7b2',
    spineColor: '#8f8d88',
    endpaperColor: '#141414',
    baseTilt: 11,
    note: 'Restraint as a method. Whitespace, rhythm and the systems behind calm interfaces and books.',
    pricesMinor: { ebook: 139900, paperback: 204900, hardcover: 279900 },
    stock: { paperback: 19, hardcover: 11 },
    samples: [
      'Silence As Structure\n\nRestraint is not the absence of ideas; it is the discipline of keeping only what serves the reader. Whitespace slows pulse rate and restores hierarchy.\n\nEvery border you omit reduces cognitive friction.',
      'Rhythm Across Surfaces\n\nBooks and software share the same secret: predictable spacing ratios. A tight scale of 4, 8, 16, 24, and 48 units aligns captions, cards, and margins without guesswork.',
      'Calm Interaction\n\nMotion should confirm physical cause and effect, never demand applause. Gentle spring damping settles like paper coming to rest on a desk.\n\nRead the full volume for complete token tables and interface audits.'
    ]
  },
  {
    id: 'book-colour-is-a-verb',
    slug: 'colour-is-a-verb-lena-fosse',
    coverId: '20261121_033349_28c091d1-780b-4588-a455-5005f6e8cf61',
    title: 'Colour Is a Verb',
    authorName: 'Lena Fosse',
    authorSlug: 'lena-fosse',
    authorBio: 'Colour theorist, risograph publisher, and art director in Oslo.',
    category: 'Posters',
    pages: 184,
    year: 2025,
    scoreTenths: 46,
    coverColor: '#ec3d8c',
    spineColor: '#bf2a6c',
    endpaperColor: '#ffe066',
    baseTilt: -6,
    note: 'Colour as action: 120 palettes that change how a room, a page or a brand behaves.',
    pricesMinor: { ebook: 129900, paperback: 189900, hardcover: 259900 },
    stock: { paperback: 21, hardcover: 13 },
    samples: [
      'Colour Does Work\n\nStop treating colour as frosting applied on Friday afternoon. Colour directs traffic, signals warmth, creates depth, and alters perceived scale.\n\nA tiny dab of fluorescent yellow next to charcoal transforms the mood of an entire spread.',
      'Relative Perception\n\nNo swatch exists alone. A warm grey looks blue beside orange and rosy beside olive. Always test palettes at real proportions, never equal squares.',
      'Print Vs Screen\n\nSpot inks vibrate on uncoated cotton stock in ways backlit RGB pixels approximate through luminance contrast.\n\nDive into all 120 tested combinations with Pantone and sRGB ratios inside.'
    ]
  },
  {
    id: 'book-letters-in-motion',
    slug: 'letters-in-motion-kai-mendez',
    coverId: '20261121_033349_daee32f0-2cba-4282-9a73-3a9867931dba',
    title: 'Letters in Motion',
    authorName: 'Kai Mendez',
    authorSlug: 'kai-mendez',
    authorBio: 'Motion typographer and title-sequence director based in Mexico City.',
    category: 'Typography',
    pages: 220,
    year: 2025,
    scoreTenths: 48,
    coverColor: '#121212',
    spineColor: '#000000',
    endpaperColor: '#d7ff3a',
    baseTilt: 17,
    note: 'The kinetic type handbook: timing, easing and how to make words move without losing their meaning.',
    pricesMinor: { ebook: 159900, paperback: 229900, hardcover: 309900 },
    stock: { paperback: 16, hardcover: 10 },
    samples: [
      'Timing Is Tone Of Voice\n\nA word snapping into place with zero overshoot feels authoritative. The same word easing into rest with spring bounce feels playful and conversational.\n\nMotion adds punctuation that static ink cannot print.',
      'Legibility While Moving\n\nNever animate tracking, rotation, and scale simultaneously at high speed. Anchor one axis so the reader stays oriented while emotion travels through timing.',
      'Variable Axes As Choreography\n\nInterpolating weight and width smoothly over scroll or audio turns letterforms into living actors.\n\nContinue in the full handbook for frame-by-frame timing curves and CSS physics formulas.'
    ]
  },
  {
    id: 'book-the-honest-page',
    slug: 'the-honest-page-clara-weiss',
    coverId: '20261121_033349_da8b7941-c1f0-47e8-b671-f0e1c4059711',
    title: 'The Honest Page',
    authorName: 'Clara Weiss',
    authorSlug: 'clara-weiss',
    authorBio: 'Book designer and editorial director with thirty years of literary monographs.',
    category: 'Layout',
    pages: 264,
    year: 2021,
    scoreTenths: 49,
    coverColor: '#f4f0e6',
    spineColor: '#d8d2c3',
    endpaperColor: '#d62b20',
    baseTilt: -12,
    note: 'Editorial layout without tricks — hierarchy, measure and the respect a reader deserves.',
    pricesMinor: { ebook: 189900, paperback: 269900, hardcover: 369900 },
    saleEbookMinor: 159900,
    stock: { paperback: 17, hardcover: 8 },
    samples: [
      'Serving Long Reading\n\nA book succeeds when its design disappears twenty seconds into chapter one. Optimal measure—between fifty-five and sixty-eight characters per line—lets the eye glide without losing its row.',
      'Generous Inner Margins\n\nBooks are held by thumbs and curve into a spine gutter. Skimping on the inner margin forces readers to crack the binding just to finish a sentence.',
      'Hierarchy In One Typeface\n\nBefore reaching for a second family, exhaust size, caps, italic, and spacing within a single well-cut serif.\n\nThe full monograph illustrates classic Canon proportions alongside contemporary editorial grids.'
    ]
  },
  {
    id: 'book-signal-and-noise',
    slug: 'signal-and-noise-omar-reyes',
    coverId: '20261121_033348_9e021045-5de0-46f4-bc5d-c9dda64062c3',
    title: 'Signal & Noise',
    authorName: 'Omar Reyes',
    authorSlug: 'omar-reyes',
    authorBio: 'Brand strategist and visual systems architect working in Toronto and Madrid.',
    category: 'Branding',
    pages: 236,
    year: 2024,
    scoreTenths: 47,
    coverColor: '#f5e72d',
    spineColor: '#d6c61b',
    endpaperColor: '#141414',
    baseTilt: 7,
    note: 'Branding in a crowded world: how distinct brands cut through without shouting louder.',
    pricesMinor: { ebook: 139900, paperback: 204900, hardcover: 279900 },
    stock: { paperback: 25, hardcover: 15 },
    samples: [
      'Distinctiveness Beats Volume\n\nWhen every competitor shouts in bold sans-serif gradients, raising the volume only blends into the background hum. Distinctiveness comes from owning an unexpected angle and repeating it patiently.',
      'Memory Structures\n\nShapes, sonic cues, packaging silhouettes, and tonal quirks build mental availability faster than slogans.\n\nConsistency compounds across years; novelty resets the clock every quarter.',
      'Designing For Endurance\n\nBuild brand assets sturdy enough to handle co-branding, tiny favicons, and loud trade floors without breaking.\n\nFinish the book for complete audits across twenty global rebrands.'
    ]
  }
];
