/**
 * Activity authoring (Phase 20).
 *
 * The orchestrator decides *that* an activity would help; this module decides
 * *which* format and writes the actual content. Everything comes from a curated
 * concept bank, so a generated activity is a real exercise about the concept in
 * the lesson rather than a generic template with the topic pasted in.
 *
 * If a concept has no bank entry the author returns null. Nothing is invented to
 * fill the gap, and the caller reports "no activity for this concept" instead.
 */
import {
  type ActivityKind,
  type ActivitySpec,
  type Difficulty,
  type MatchingActivity,
  type CellsActivity,
  type OrderingActivity,
  type CategorizeActivity,
  type LabelDiagramActivity,
  type ActivityItem,
  type ActivityOption,
} from "./activity.js";

export interface ActivityContext {
  /** The concept the lesson is on, in curriculum words. */
  concept: string;
  subject: string;
  difficulty?: Difficulty;
  objective?: string;
  /** A confusion the learner has already shown, used to pick distractor and hints. */
  misconception?: string;
  /** A format the teacher asked for (still checked against the bank). */
  preferredKind?: ActivityKind;
}

export interface ActivityPlan {
  kind: ActivityKind;
  difficulty: Difficulty;
  itemCount: number;
  reason: string;
}

export interface ConceptBankEntry {
  /** Canonical key, lowercase. */
  key: string;
  /** Words that should map to this entry when a lesson names the concept. */
  aliases: string[];
  subject: string;
  objective: string;
  explanation: string;
  related: string[];
  matching: Array<{ left: string; right: string }>;
  cells: { template: string; blanks: Array<{ word: string; accepts?: string[]; hint?: string }> };
  ordering: string[];
  categorize: { categories: string[]; items: Array<{ text: string; group: string }> };
  /** Plausible wrong answers for the stretch level. */
  distractors: string[];
  hints: string[];
  misconception: string;
}

const BANK: ConceptBankEntry[] = [
  {
    key: "fractions",
    aliases: ["fraction", "fractions", "equivalent fractions", "simplify fractions"],
    subject: "math",
    objective: "Match each fraction to its decimal and percent form.",
    explanation:
      "A fraction is a division: 1/2 means one divided by two. To compare a fraction with a decimal, divide the top by the bottom; to read it as a percent, multiply that decimal by 100.",
    related: ["division", "decimals", "percentages"],
    matching: [
      { left: "1/2", right: "0.5" },
      { left: "1/4", right: "0.25" },
      { left: "3/4", right: "0.75" },
      { left: "1/5", right: "0.2" },
      { left: "2/5", right: "0.4" },
      { left: "3/5", right: "0.6" },
      { left: "1/10", right: "0.1" },
    ],
    cells: {
      template:
        "To turn a fraction into a decimal, divide the {{top}} by the {{bottom}}. So 3/4 = {{decimal}}, which is {{percent}} percent.",
      blanks: [
        { word: "numerator", accepts: ["top", "numerator"] },
        { word: "denominator", accepts: ["bottom", "denominator"] },
        { word: "0.75" },
        { word: "75" },
      ],
    },
    ordering: [
      "Write the fraction as a division: top divided by bottom.",
      "Do the division to get a decimal.",
      "Multiply the decimal by 100 to get a percent.",
      "Check the answer is reasonable: a half is 50 percent.",
    ],
    categorize: {
      categories: ["Less than one half", "Exactly one half", "More than one half"],
      items: [
        { text: "1/4", group: "Less than one half" },
        { text: "2/5", group: "Less than one half" },
        { text: "1/2", group: "Exactly one half" },
        { text: "3/4", group: "More than one half" },
        { text: "4/6", group: "More than one half" },
        { text: "5/10", group: "Exactly one half" },
        { text: "3/8", group: "Less than one half" },
      ],
    },
    distractors: ["1.5", "0.05", "0.45", "150"],
    hints: [
      "Divide the top number by the bottom number.",
      "For a percent, move the decimal point two places to the right.",
      "A half is 0.5 and 50 percent; use that to sanity-check your answer.",
    ],
    misconception: "Reads a fraction as two whole numbers instead of a division.",
  },
  {
    key: "photosynthesis",
    aliases: ["photosynthesis", "light reactions", "chloroplast"],
    subject: "science",
    objective: "Put the stages of photosynthesis in order and match each input to what it becomes.",
    explanation:
      "Photosynthesis uses light energy to join carbon dioxide and water into glucose, releasing oxygen. The light-dependent step splits water; the light-independent step fixes carbon dioxide into sugar.",
    related: ["plant cell", "chlorophyll", "respiration"],
    matching: [
      { left: "Light energy", right: "Absorbed by chlorophyll" },
      { left: "Water", right: "Split to release oxygen" },
      { left: "Carbon dioxide", right: "Fixed into sugar" },
      { left: "Oxygen", right: "Released as a by-product" },
      { left: "Glucose", right: "Used for growth or stored as starch" },
      { left: "Chloroplast", right: "Where the reactions happen" },
    ],
    cells: {
      template:
        "Plants capture {{input}} in the chloroplast, split {{water}} and combine its hydrogen with {{gas}} to build {{sugar}}.",
      blanks: [
        { word: "light", accepts: ["light", "sunlight", "light energy"] },
        { word: "water" },
        { word: "carbon dioxide", accepts: ["carbon dioxide", "co2"] },
        { word: "glucose", accepts: ["glucose", "sugar"] },
      ],
    },
    ordering: [
      "Chlorophyll absorbs light energy.",
      "Water is split, releasing oxygen.",
      "Carbon dioxide is fixed into an intermediate.",
      "Glucose is built from the fixed carbon.",
      "Sugars are stored as starch or used for growth.",
    ],
    categorize: {
      categories: ["Input of photosynthesis", "Output of photosynthesis"],
      items: [
        { text: "Light energy", group: "Input of photosynthesis" },
        { text: "Carbon dioxide", group: "Input of photosynthesis" },
        { text: "Water", group: "Input of photosynthesis" },
        { text: "Oxygen", group: "Output of photosynthesis" },
        { text: "Glucose", group: "Output of photosynthesis" },
      ],
    },
    distractors: ["Nitrogen", "Methane", "Protein", "Fossil fuel"],
    hints: [
      "Start with what the leaf takes in, then what it gives out.",
      "Water is the molecule that gets split, not carbon dioxide.",
      "Remember the balanced equation: six CO2 and six water give one glucose and six oxygen.",
    ],
    misconception: "Believes plants take their food from the soil instead of making it from light.",
  },
  {
    key: "plant cell",
    aliases: ["plant cell", "cell structure", "organelles", "animal cell"],
    subject: "science",
    objective: "Match each organelle to its job, then label a plant cell.",
    explanation:
      "A plant cell has a cell wall for support, chloroplasts for photosynthesis, a large vacuole for water, and the same nucleus and mitochondria as an animal cell.",
    related: ["photosynthesis", "cells", "organelle"],
    matching: [
      { left: "Cell wall", right: "Supports and protects the cell" },
      { left: "Chloroplast", right: "Captures light for photosynthesis" },
      { left: "Vacuole", right: "Stores water and keeps the cell firm" },
      { left: "Nucleus", right: "Holds the genetic instructions" },
      { left: "Mitochondrion", right: "Releases energy from glucose" },
      { left: "Cytoplasm", right: "Where the reactions take place" },
    ],
    cells: {
      template:
        "A plant cell has a {{wall}} for support, {{organelle}} filled with water, and {{green}} where light is captured.",
      blanks: [
        { word: "cell wall", accepts: ["cell wall", "wall"] },
        { word: "vacuole", accepts: ["vacuole"] },
        { word: "chloroplast", accepts: ["chloroplast", "chloroplasts"] },
      ],
    },
    ordering: [
      "The cell wall lets water and gases through.",
      "Light reaches the chloroplasts.",
      "Chlorophyll absorbs the light energy.",
      "Sugar is made in the cytoplasm.",
      "The sugar is used or stored.",
    ],
    categorize: {
      categories: ["Plant cell only", "Both plant and animal cells"],
      items: [
        { text: "Cell wall", group: "Plant cell only" },
        { text: "Chloroplast", group: "Plant cell only" },
        { text: "Large vacuole", group: "Plant cell only" },
        { text: "Nucleus", group: "Both plant and animal cells" },
        { text: "Mitochondrion", group: "Both plant and animal cells" },
        { text: "Cell membrane", group: "Both plant and animal cells" },
      ],
    },
    distractors: ["Nervous system", "Bone marrow", "Gills", "Fur"],
    hints: [
      "Ask what each part would need in order to do its job.",
      "Only one organelle captures light energy - it is green because of chlorophyll.",
      "The vacuole is about water; the wall is about support.",
    ],
    misconception: "Confuses the cell wall with the cell membrane.",
  },
  {
    key: "water cycle",
    aliases: ["water cycle", "evaporation condensation", "rain cycle"],
    subject: "science",
    objective: "Order the water cycle and match each process to what it does.",
    explanation:
      "The Sun evaporates water, the vapour condenses into clouds, water falls as precipitation, and it collects in rivers and oceans before the cycle repeats.",
    related: ["evaporation", "condensation", "precipitation"],
    matching: [
      { left: "Evaporation", right: "Liquid water becomes vapour" },
      { left: "Condensation", right: "Vapour becomes droplets" },
      { left: "Precipitation", right: "Water falls as rain or snow" },
      { left: "Collection", right: "Water gathers in rivers and seas" },
      { left: "Transpiration", right: "Plants release water vapour" },
    ],
    cells: {
      template:
        "The Sun causes {{a}}. The vapour rises, cools and {{b}} into clouds. Water then falls as {{c}}.",
      blanks: [
        { word: "evaporation", accepts: ["evaporation"] },
        { word: "condenses", accepts: ["condenses", "condensation"] },
        { word: "precipitation", accepts: ["precipitation", "rain"] },
      ],
    },
    ordering: [
      "The Sun heats the surface of the water.",
      "Water evaporates into vapour.",
      "Vapour cools and condenses into clouds.",
      "Water falls as precipitation.",
      "Water collects in rivers, lakes and oceans.",
    ],
    categorize: {
      categories: ["Heating water", "Cooling water"],
      items: [
        { text: "Evaporation", group: "Heating water" },
        { text: "Boiling", group: "Heating water" },
        { text: "Condensation", group: "Cooling water" },
        { text: "Forming dew", group: "Cooling water" },
      ],
    },
    distractors: ["Photosynthesis", "Digestion", "Erosion", "Combustion"],
    hints: [
      "Start where the Sun gives the water energy.",
      "Cooling is what turns vapour back into droplets.",
      "Rain, snow and hail all belong to the same stage.",
    ],
    misconception: "Thinks clouds are made of water vapour alone, not droplets.",
  },
  {
    key: "parts of speech",
    aliases: ["parts of speech", "noun verb adjective", "grammar"],
    subject: "english",
    objective: "Match each part of speech to its job and sort words into the right group.",
    explanation:
      "A noun names a person, place or thing; a verb shows an action or state; an adjective describes a noun; an adverb describes how, when or where something happens.",
    related: ["grammar", "sentences", "words"],
    matching: [
      { left: "Noun", right: "Names a person, place or thing" },
      { left: "Verb", right: "Shows an action or a state" },
      { left: "Adjective", right: "Describes a noun" },
      { left: "Adverb", right: "Describes how an action happens" },
      { left: "Pronoun", right: "Stands in for a noun" },
    ],
    cells: {
      template:
        "In \"The small dog barked loudly\", \"dog\" is a {{a}}, \"barked\" is a {{b}} and \"loudly\" is an {{c}}.",
      blanks: [
        { word: "noun" },
        { word: "verb" },
        { word: "adverb" },
      ],
    },
    ordering: [
      "Find the verb: what is happening?",
      "Find the noun: who or what is doing it?",
      "Add adjectives to describe the noun.",
      "Add adverbs to describe how the action happens.",
    ],
    categorize: {
      categories: ["Noun", "Verb", "Adjective", "Adverb"],
      items: [
        { text: "river", group: "Noun" },
        { text: "jump", group: "Verb" },
        { text: "bright", group: "Adjective" },
        { text: "quickly", group: "Adverb" },
        { text: "teacher", group: "Noun" },
        { text: "sing", group: "Verb" },
      ],
    },
    distractors: ["preposition", "conjunction", "interjection"],
    hints: [
      "Ask what job the word is doing in the sentence, not what it looks like.",
      "Adjectives sit before nouns; adverbs often end in -ly.",
      "The same word can change job in a different sentence.",
    ],
    misconception: "Identifies a word's part of speech by its meaning alone, ignoring its job in the sentence.",
  },
  {
    key: "capitals",
    aliases: ["capitals", "capital cities", "countries and capitals", "world geography"],
    subject: "geography",
    objective: "Match each country to its capital and sort countries by continent.",
    explanation:
      "A capital city is where a country's government sits. It is not always the largest city: Australia's capital is Canberra, not Sydney.",
    related: ["countries", "continents", "maps"],
    matching: [
      { left: "France", right: "Paris" },
      { left: "Japan", right: "Tokyo" },
      { left: "Australia", right: "Canberra" },
      { left: "Canada", right: "Ottawa" },
      { left: "Brazil", right: "Brasilia" },
      { left: "Egypt", right: "Cairo" },
    ],
    cells: {
      template:
        "Japan's capital is {{a}}, while Australia's is {{b}} - not {{c}}, its largest city.",
      blanks: [
        { word: "Tokyo" },
        { word: "Canberra" },
        { word: "Sydney" },
      ],
    },
    ordering: [
      "Read the country name.",
      "Recall the continent it belongs to.",
      "Name the city where its government sits.",
      "Check it is the capital, not the largest city.",
    ],
    categorize: {
      categories: ["Europe", "Asia", "Africa"],
      items: [
        { text: "France", group: "Europe" },
        { text: "Japan", group: "Asia" },
        { text: "Egypt", group: "Africa" },
        { text: "Kenya", group: "Africa" },
        { text: "Spain", group: "Europe" },
        { text: "India", group: "Asia" },
      ],
    },
    distractors: ["Sydney", "Istanbul", "Rio de Janeiro", "Toronto"],
    hints: [
      "Think of the continent first; it narrows the set of cities.",
      "The largest city and the capital are often different.",
      "One of these capitals is on a planned site built in the 1900s.",
    ],
    misconception: "Assumes the largest city is always the capital.",
  },
  {
    key: "angles",
    aliases: ["angles", "angle types", "geometry angles"],
    subject: "math",
    objective: "Match each angle type to its size and sort examples by type.",
    explanation:
      "An acute angle is under 90 degrees, a right angle is exactly 90, an obtuse angle is between 90 and 180, a straight angle is 180, and a reflex angle is over 180.",
    related: ["geometry", "triangles", "degrees"],
    matching: [
      { left: "Acute angle", right: "Less than 90 degrees" },
      { left: "Right angle", right: "Exactly 90 degrees" },
      { left: "Obtuse angle", right: "Between 90 and 180 degrees" },
      { left: "Straight angle", right: "Exactly 180 degrees" },
      { left: "Reflex angle", right: "More than 180 degrees" },
    ],
    cells: {
      template:
        "A 90 degree angle is called a {{a}}. A 45 degree angle is {{b}}. A 130 degree angle is {{c}}.",
      blanks: [
        { word: "right angle", accepts: ["right angle", "right"] },
        { word: "acute", accepts: ["acute", "acute angle"] },
        { word: "obtuse", accepts: ["obtuse", "obtuse angle"] },
      ],
    },
    ordering: [
      "Estimate the angle against a right angle.",
      "Decide whether it is under, at or over 90 degrees.",
      "Name the angle type.",
      "Check with a protractor if one is available.",
    ],
    categorize: {
      categories: ["Acute", "Right", "Obtuse"],
      items: [
        { text: "30 degrees", group: "Acute" },
        { text: "75 degrees", group: "Acute" },
        { text: "90 degrees", group: "Right" },
        { text: "100 degrees", group: "Obtuse" },
        { text: "150 degrees", group: "Obtuse" },
      ],
    },
    distractors: ["45 degrees", "180 degrees", "360 degrees"],
    hints: [
      "Compare the angle to the corner of a square.",
      "Right is exactly 90, not 'about 90'.",
      "Obtuse is between right and straight.",
    ],
    misconception: "Calls any wide angle obtuse, including straight angles.",
  },
];

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

/** Find the bank entry that matches the lesson's concept, or undefined. */
export function bankEntryFor(concept: string, subject?: string): ConceptBankEntry | undefined {
  const needle = normalize(concept);
  if (needle.length === 0) return undefined;
  let best: { entry: ConceptBankEntry; score: number } | undefined;
  for (const entry of BANK) {
    if (subject && entry.subject !== subject) continue;
    const candidates = [entry.key, ...entry.aliases];
    for (const candidate of candidates) {
      const alias = normalize(candidate);
      if (alias.length === 0) continue;
      const hit = needle.includes(alias) || alias.includes(needle);
      if (!hit) continue;
      const score = alias.length;
      if (!best || score > best.score) best = { entry, score };
    }
  }
  return best?.entry;
}

/** How many items and how much help each level uses. */
function shapeFor(difficulty: Difficulty): { items: number; distractors: number } {
  if (difficulty === "foundation") return { items: 3, distractors: 0 };
  if (difficulty === "stretch") return { items: 6, distractors: 2 };
  return { items: 5, distractors: 1 };
}

/**
 * Choose the format. The rules are deliberately simple and explainable:
 *  - a confusion between two specific things is best cleared by matching;
 *  - a process needs ordering;
 *  - "which group does this belong to" mistakes need categorising;
 *  - otherwise matching for definitions, cells for close reading of a passage.
 */
export function planActivity(context: ActivityContext): ActivityPlan | null {
  const entry = bankEntryFor(context.concept, context.subject);
  if (!entry) return null;
  const difficulty = context.difficulty ?? "core";
  const shape = shapeFor(difficulty);
  const available: ActivityKind[] = ["matching", "cells", "ordering", "categorize"];
  const wanted = context.preferredKind && available.includes(context.preferredKind)
    ? context.preferredKind
    : undefined;
  const misconception = normalize(context.misconception ?? "");
  // A process is about what follows what; everything else in the bank is a set
  // of linked ideas, which matching tests one link at a time.
  const isProcess = /cycle|photosynthesis|process|steps|order|sequence|digest|reaction|stage/.test(
    normalize(`${entry.key} ${entry.aliases.join(" ")}`),
  );
  const guess: ActivityKind =
    misconception.includes("order") || misconception.includes("sequence")
      ? "ordering"
      : misconception.includes("group") || misconception.includes("categor")
        ? "categorize"
        : misconception.includes("confus")
          ? "matching"
          : isProcess
            ? "ordering"
            : "matching";
  const kind = wanted ?? guess;
  const reason =
    kind === "ordering"
      ? "The concept is a process, so putting the stages in order tests the causal chain."
      : kind === "categorize"
        ? "The concept splits into named groups, so sorting each item shows whether the boundaries are clear."
        : kind === "cells"
          ? "The definition is best tested inside a sentence, so the learner has to supply the exact term."
          : "The concept pairs two sets of things, so matching tests each link rather than the set as a whole.";
  return { kind, difficulty, itemCount: shape.items, reason };
}

function idFor(context: ActivityContext, kind: ActivityKind, suffix: string): string {
  const base = normalize(`${context.subject} ${context.concept}`).replace(/\s+/g, "-");
  return `act-${base}-${kind}-${suffix}`;
}

/** Deterministic order: the same activity always renders the same way. */
export function stableOrder<T>(items: readonly T[], seed: string): T[] {
  const out = [...items];
  let hash = 7;
  for (const ch of seed) hash = (hash * 41 + ch.charCodeAt(0)) % 1000003;
  for (let i = out.length - 1; i > 0; i -= 1) {
    hash = (hash * 1103515245 + 12345) % 2147483647;
    const j = Math.abs(hash) % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function pickDistractors(entry: ConceptBankEntry, count: number, seed: string): string[] {
  return stableOrder(entry.distractors, seed).slice(0, count);
}

/** Write the activity the plan describes. Null when the concept has no content. */
export function authorActivity(context: ActivityContext): ActivitySpec | null {
  const plan = planActivity(context);
  const entry = bankEntryFor(context.concept, context.subject);
  if (!plan || !entry) return null;
  const difficulty = plan.difficulty;
  const shape = shapeFor(difficulty);
  const concept = context.concept.trim() || entry.key;
  const common = {
    id: idFor(context, plan.kind, difficulty),
    concept,
    subject: entry.subject,
    objective: context.objective ?? entry.objective,
    difficulty,
    hints: entry.hints.slice(0, difficulty === "foundation" ? 3 : difficulty === "core" ? 3 : 2),
    explanation: entry.explanation,
    estimatedMinutes: plan.itemCount * 2,
    relatedConcepts: entry.related,
  };

  if (plan.kind === "matching") {
    const pairs = entry.matching.slice(0, Math.max(3, shape.items));
    const right: ActivityItem[] = pairs.map((pair, index) => ({
      id: `r${index + 1}`,
      text: pair.right,
    }));
    for (const [index, text] of pickDistractors(entry, shape.distractors, common.id).entries()) {
      right.push({ id: `d${index + 1}`, text, distractor: true } as ActivityItem);
    }
    const activity: MatchingActivity = {
      ...common,
      kind: "matching",
      title: `Match the following: ${concept}`,
      instructions:
        "Choose a card on the left, then the answer it belongs with on the right. You can change an answer before you submit.",
      left: pairs.map((pair, index) => ({ id: `l${index + 1}`, text: pair.left })),
      right: stableOrder(right, `${common.id}-right`),
      answers: Object.fromEntries(
        pairs.map((pair, index) => [[`l${index + 1}`], [`r${index + 1}`]]).map(([left, right2]) => [
          (left as string[])[0]!,
          right2 as string[],
        ]),
      ),
      allowManyToOne: false,
      requireAllUsed: shape.distractors === 0,
      source: undefined,
    };
    return activity;
  }

  if (plan.kind === "cells") {
    const blanks = entry.cells.blanks.slice(0, Math.max(2, Math.min(4, shape.items)));
    const cellIds = blanks.map((_blank, index) => `c${index + 1}`);
    let template = entry.cells.template;
    // Rewrite the template's own placeholder names to our stable ids.
    let index = 0;
    template = template.replace(/\{\{[a-zA-Z0-9_-]+\}\}/g, () => `{{${cellIds[index++] ?? `c${index}`}}}`);
    const options: ActivityOption[] = [
      ...blanks.map((blank, position) => ({
        id: `o${position + 1}`,
        text: blank.word,
      })),
      ...pickDistractors(entry, shape.distractors, common.id).map((text, position) => ({
        id: `dx${position + 1}`,
        text,
        distractor: true,
      })),
    ];
    const activity: CellsActivity = {
      ...common,
      kind: "cells",
      title: `Fill the empty cells: ${concept}`,
      instructions:
        "Drag an option into a cell, or tap an option and then the cell. Every option is used once unless the activity says otherwise.",
      template,
      cells: blanks.map((blank, position) => ({
        id: cellIds[position]!,
        label: `Cell ${position + 1}`,
        accepts: [`o${position + 1}`],
        acceptsText: blank.accepts ?? [blank.word],
        ...(blank.hint ? { hint: blank.hint } : {}),
        explanation: `"${blank.word}" is the term this sentence needs.`,
      })),
      options: stableOrder(options, `${common.id}-options`),
    };
    return activity;
  }

  if (plan.kind === "ordering") {
    const steps = entry.ordering.slice(0, Math.max(4, shape.items));
    const activity: OrderingActivity = {
      ...common,
      kind: "ordering",
      title: `Put it in order: ${concept}`,
      instructions:
        "Drag a step, or use the arrows, until the sequence reads correctly from top to bottom.",
      items: steps.map((text, index) => ({ id: `s${index + 1}`, text })),
    };
    return activity;
  }

  // categorize
  const categories = entry.categorize.categories;
  const items = entry.categorize.items.slice(0, Math.max(4, shape.items));
  const activity: CategorizeActivity = {
    ...common,
    kind: "categorize",
    title: `Sort into groups: ${concept}`,
    instructions:
      "Drag each card into its group, or tap the card and then the group. Cards can be moved again before you submit.",
    categories: categories.map((text, index) => ({ id: `g${index + 1}`, text })),
    items: items.map((item, index) => ({ id: `i${index + 1}`, text: item.text })),
    answers: Object.fromEntries(
      items.map((item, index) => [
        `i${index + 1}`,
        [categories.map((text, position) => ({ text, id: `g${position + 1}` })).find((c) => c.text === item.group)?.id ?? "g1"],
      ]),
    ),
    allowUnclassified: false,
  };
  return activity;
}

/** A diagram activity for a concept, when the bank describes one. */
export function authorLabelActivity(context: ActivityContext): LabelDiagramActivity | null {
  const entry = bankEntryFor(context.concept, context.subject);
  if (!entry) return null;
  if (normalize(entry.key) !== "plant cell" && normalize(entry.key) !== "plantcell") return null;
  const labels: ActivityItem[] = [
    { id: "l1", text: "Cell wall" },
    { id: "l2", text: "Chloroplast" },
    { id: "l3", text: "Vacuole" },
    { id: "l4", text: "Nucleus" },
    { id: "l5", text: "Mitochondrion" },
  ];
  const regions = [
    { id: "wall", label: "Outer boundary", accepts: ["l1"], x: 0.04, y: 0.06, w: 0.24, h: 0.11 },
    { id: "chloro", label: "Green oval", accepts: ["l2"], x: 0.2, y: 0.62, w: 0.2, h: 0.11 },
    { id: "vacuole", label: "Large central space", accepts: ["l3"], x: 0.5, y: 0.5, w: 0.26, h: 0.11 },
    { id: "nucleus", label: "Round body with DNA", accepts: ["l4"], x: 0.44, y: 0.38, w: 0.22, h: 0.11 },
    { id: "mito", label: "Rod with folded membranes", accepts: ["l5"], x: 0.62, y: 0.24, w: 0.26, h: 0.11 },
  ];
  return {
    id: idFor(context, "label_diagram", "core"),
    kind: "label_diagram",
    title: "Label the plant cell",
    concept: context.concept,
    subject: entry.subject,
    objective: "Name the main parts of a plant cell.",
    instructions: "Drag each label onto the part it names, or tap a label and then its part.",
    difficulty: "core",
    hints: entry.hints,
    explanation: entry.explanation,
    estimatedMinutes: 5,
    relatedConcepts: entry.related,
    viewBox: [1000, 700],
    shapes: [
      { type: "rect", x: 60, y: 60, w: 880, h: 580, tone: "outline" },
      { type: "circle", cx: 500, cy: 350, r: 230, tone: "fill" },
      { type: "circle", cx: 500, cy: 350, r: 60, tone: "accent" },
      { type: "circle", cx: 300, cy: 470, r: 55, tone: "outline" },
      { type: "circle", cx: 690, cy: 260, r: 40, tone: "outline" },
    ],
    labels,
    regions,
  };
}

export function knownConcepts(): Array<{ key: string; subject: string; aliases: string[] }> {
  return BANK.map((entry) => ({ key: entry.key, subject: entry.subject, aliases: entry.aliases }));
}
