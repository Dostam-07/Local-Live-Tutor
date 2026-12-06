/**
 * The illustrations themselves (Phase 21).
 *
 * Each one is built from geometry: real organ shapes, stacked layers, gradient
 * shading and a light direction, so the drawing reads as a designed teaching
 * plate rather than a set of outlines. All coordinates are computed here.
 *
 * Light comes from the top left in every plate, because a consistent light
 * direction is most of what makes a diagram look drawn rather than assembled.
 */
import {
  bandPath,
  blobPath,
  ellipsePath,
  layoutIllustrationLabels,
  polygonPath,
  roundedRectPath,
  type IllustrationLayer,
  type IllustrationScene,
  type IllustrationShape,
} from "./illustration.js";

const shape = (init: IllustrationShape): IllustrationShape => ({
  opacity: 1,
  ...init,
});

// ---------------------------------------------------------------------------
// Plant cell
// ---------------------------------------------------------------------------

function plantCell(): IllustrationScene {
  const wallShapes: IllustrationShape[] = [
    // Wall: two lines with thickness between them, as a plant cell wall has.
    shape({ id: "wall-fill", d: roundedRectPath(150, 74, 880, 540, 96), gradient: "wall", component: "wall", stroke: "#a3906a", strokeWidth: 3 }),
    shape({ id: "wall-inner-line", d: roundedRectPath(178, 100, 824, 488, 82), fill: "none", stroke: "#b8a67c", strokeWidth: 2.5, component: "wall", opacity: 0.85 }),
  ];

  const membraneShapes: IllustrationShape[] = [
    shape({ id: "membrane", d: roundedRectPath(190, 112, 800, 464, 74), gradient: "membrane", stroke: "#5f9c73", strokeWidth: 4, component: "membrane" }),
    shape({ id: "membrane-shine", d: roundedRectPath(204, 124, 772, 440, 66), fill: "none", stroke: "#cfebd8", strokeWidth: 1.5, component: "membrane", opacity: 0.7 }),
  ];

  const cytoplasm: IllustrationShape[] = [
    shape({ id: "cytoplasm", d: roundedRectPath(200, 120, 780, 448, 70), fill: "#e8f4ea", component: "cytoplasm", opacity: 0.9 }),
    // Texture: faint vesicles, so the space is a place and not a blank panel.
    ...Array.from({ length: 9 }, (_, index) =>
      shape({
        id: `vesicle-${index}`,
        circle: [268 + ((index * 83) % 620), 190 + ((index * 61) % 320), 7 + (index % 3) * 3] as [number, number, number],
        fill: "#cfe6d4",
        component: "cytoplasm",
        opacity: 0.75,
      }),
    ),
  ];

  const vacuole: IllustrationShape[] = [
    shape({ id: "vacuole", d: blobPath(770, 330, 220, 190, { wobble: 0.05, seed: 21, points: 16 }), gradient: "vacuole", stroke: "#7cb8dc", strokeWidth: 3, component: "vacuole" }),
    shape({ id: "vacuole-shine", d: blobPath(722, 276, 90, 62, { wobble: 0.12, seed: 8, points: 10, rotation: -20 }), fill: "#ffffff", component: "vacuole", opacity: 0.35 }),
  ];

  const nucleus: IllustrationShape[] = [
    shape({ id: "nucleus", d: blobPath(392, 300, 118, 112, { wobble: 0.045, seed: 5, points: 18 }), gradient: "nucleus", stroke: "#5a63b0", strokeWidth: 3, component: "nucleus" }),
    shape({ id: "nucleus-inner", d: blobPath(392, 300, 96, 90, { wobble: 0.07, seed: 11, points: 14 }), fill: "#98a1e4", component: "nucleus", opacity: 0.55 }),
    shape({ id: "nucleolus", d: blobPath(410, 312, 40, 36, { wobble: 0.1, seed: 3, points: 10 }), fill: "#4d3f8f", component: "nucleus" }),
    shape({ id: "nucleus-shine", d: ellipsePath(356, 258, 34, 22, -28), fill: "#ffffff", component: "nucleus", opacity: 0.28 }),
    // Pores: a real nucleus is dotted with them.
    ...Array.from({ length: 10 }, (_, index) => {
      const angle = (index / 10) * Math.PI * 2 + 0.3;
      return shape({
        id: `pore-${index}`,
        circle: [392 + Math.cos(angle) * 114, 300 + Math.sin(angle) * 108, 5] as [number, number, number],
        fill: "#414b96",
        component: "nucleus",
      });
    }),
  ];

  const chloroplasts: IllustrationShape[] = [];
  const chloroplastAt: Array<[number, number, number]> = [
    [262, 470, -18],
    [610, 200, 26],
    [520, 512, 8],
  ];
  chloroplastAt.forEach(([cx, cy, rotation], index) => {
    chloroplasts.push(
      shape({
        id: `chloroplast-${index}`,
        d: ellipsePath(cx, cy, 66, 38, rotation),
        gradient: "chloroplast",
        stroke: "#2b6b33",
        strokeWidth: 2.5,
        component: index === 0 ? "chloroplast" : `chloroplast-${index}`,
      }),
    );
    // Grana: the stacked discs that make the stripes.
    for (let stack = 0; stack < 4; stack += 1) {
      const offset = (stack - 1.5) * 26;
      const radians = (rotation * Math.PI) / 180;
      chloroplasts.push(
        shape({
          id: `granum-${index}-${stack}`,
          d: ellipsePath(cx + Math.cos(radians) * offset, cy + Math.sin(radians) * offset, 16, 9, rotation),
          fill: "#2f6d36",
          component: index === 0 ? "grana" : `chloroplast-${index}`,
          opacity: 0.95,
        }),
      );
    }
    chloroplasts.push(
      shape({
        id: `chloroplast-shine-${index}`,
        d: ellipsePath(cx - 18, cy - 16, 22, 10, rotation - 12),
        fill: "#d7f0d0",
        component: index === 0 ? "chloroplast" : `chloroplast-${index}`,
        opacity: 0.45,
      }),
    );
  });

  const mitochondria: IllustrationShape[] = [];
  const mitoAt: Array<[number, number, number]> = [
    [600, 392, 22],
    [352, 388, -14],
  ];
  mitoAt.forEach(([cx, cy, rotation], index) => {
    mitochondria.push(
      shape({
        id: `mitochondrion-${index}`,
        d: ellipsePath(cx, cy, 54, 28, rotation),
        gradient: "mitochondrion",
        stroke: "#8f4230",
        strokeWidth: 2.5,
        component: "mitochondrion",
      }),
    );
    // Cristae: the inner folds, drawn as a zigzag folded membrane.
    const radians = (rotation * Math.PI) / 180;
    const folds = Array.from({ length: 5 }, (_, fold) => {
      const along = (fold - 2) * 18;
      const px = cx + Math.cos(radians) * along;
      const py = cy + Math.sin(radians) * along;
      const nx = Math.cos(radians + Math.PI / 2);
      const ny = Math.sin(radians + Math.PI / 2);
      return `M${(px - nx * 18).toFixed(1)} ${(py - ny * 18).toFixed(1)}L${(px + nx * 18).toFixed(1)} ${(py + ny * 18).toFixed(1)}`;
    }).join("");
    mitochondria.push(
      shape({ id: `cristae-${index}`, d: folds, fill: "none", stroke: "#f0b8a6", strokeWidth: 3, component: "mitochondrion", opacity: 0.95 }),
    );
  });

  return {
    id: "plant-cell",
    title: "Plant cell",
    subtitle: "all the parts a plant cell needs, with what each one does",
    width: 1420,
    height: 690,
    drawOffset: [120, 0],
    content: [270, 40, 1150, 660],
    palette: {
      wall: "#d9c9a2",
      membrane: "#a9d6b6",
      nucleus: "#7c86d8",
      chloroplast: "#4a9c50",
      mitochondrion: "#c26850",
      vacuole: "#bfe4f5",
    },
    gradients: [
      { id: "wall", from: "#e6dcc0", to: "#c3b189", angle: 145 },
      { id: "membrane", from: "#c6e8d2", to: "#8fc7a3", angle: 130 },
      { id: "nucleus", from: "#9aa2e8", to: "#6771c4", angle: 120 },
      { id: "chloroplast", from: "#6cbf73", to: "#2f7a37", angle: 135 },
      { id: "mitochondrion", from: "#dd8f74", to: "#a04a34", angle: 135 },
      { id: "vacuole", from: "#dcf2fb", to: "#9fd0ea", angle: 150 },
    ],
    layers: [
      { id: "wall", shapes: wallShapes },
      { id: "membrane", shapes: membraneShapes },
      { id: "cytoplasm", shapes: cytoplasm },
      { id: "vacuole", shapes: vacuole },
      { id: "endoplasmic-reticulum", shapes: [
        shape({
          id: "er",
          d: "M300 218C340 190 372 246 412 218C452 190 486 246 526 220",
          fill: "none",
          stroke: "#c8b06b",
          strokeWidth: 9,
          component: "er",
        }),
        shape({
          id: "er-2",
          d: "M300 244C342 216 374 272 414 244C454 216 488 272 528 246",
          fill: "none",
          stroke: "#bda35e",
          strokeWidth: 6,
          component: "er",
          opacity: 0.9,
        }),
      ] },
      { id: "nucleus", shapes: nucleus },
      { id: "chloroplasts", shapes: chloroplasts },
      { id: "mitochondria", shapes: mitochondria },
      { id: "ribosomes", shapes: Array.from({ length: 22 }, (_, index) =>
        shape({
          id: `ribosome-${index}`,
          circle: [250 + ((index * 137) % 640), 170 + ((index * 89) % 360), 4.5] as [number, number, number],
          fill: "#8a7a2c",
          component: "ribosome",
          opacity: 0.9,
        }),
      ) },
    ],
    labels: [
      { id: "wall", text: "Cell wall", detail: "cellulose; keeps the shape, stops bursting", at: [162, 150], component: "wall" },
      { id: "membrane", text: "Cell membrane", detail: "controls what enters and leaves", at: [214, 522], component: "membrane" },
      { id: "cytoplasm", text: "Cytoplasm", detail: "the jelly where the reactions happen", at: [520, 146], component: "cytoplasm" },
      { id: "nucleus", text: "Nucleus", detail: "holds the DNA instructions", at: [392, 248], component: "nucleus" },
      { id: "chloroplast", text: "Chloroplast", detail: "captures light for photosynthesis", at: [604, 200], component: "chloroplast" },
      { id: "grana", text: "Grana", detail: "stacked discs holding the chlorophyll", at: [648, 214], component: "grana" },
      { id: "mitochondrion", text: "Mitochondrion", detail: "releases energy from glucose", at: [618, 388], component: "mitochondrion" },
      { id: "vacuole", text: "Vacuole", detail: "stores water and keeps the cell firm", at: [812, 380], component: "vacuole" },
      { id: "ribosome", text: "Ribosomes", detail: "build proteins", at: [470, 556], component: "ribosome" },
      { id: "er", text: "Endoplasmic reticulum", detail: "folds and moves proteins", at: [300, 220], component: "er" },
    ],
    caption: "schematic: organelle positions are illustrative and the sizes are exaggerated so they can be seen",
  };
}

// ---------------------------------------------------------------------------
// Animal cell
// ---------------------------------------------------------------------------

function animalCell(): IllustrationScene {
  const membrane = blobPath(640, 330, 400, 268, { wobble: 0.03, seed: 15, points: 22 });
  return {
    id: "animal-cell",
    title: "Animal cell",
    subtitle: "no wall, no chloroplast, no large vacuole",
    width: 1460,
    height: 690,
    drawOffset: [140, 0],
    content: [370, 40, 1190, 640],
    palette: { membrane: "#a9d6b6", nucleus: "#7c86d8", mitochondrion: "#c26850" },
    gradients: [
      { id: "membrane", from: "#cdeeda", to: "#8fc7a3", angle: 135 },
      { id: "nucleus", from: "#9aa2e8", to: "#6771c4", angle: 120 },
      { id: "mito", from: "#dd8f74", to: "#a04a34", angle: 135 },
      { id: "golgi", from: "#e5b7d3", to: "#bb7ba6", angle: 140 },
    ],
    layers: [
      { id: "membrane", shapes: [
        shape({ id: "membrane", d: membrane, gradient: "membrane", stroke: "#5f9c73", strokeWidth: 4, component: "membrane" }),
        shape({ id: "membrane-shine", d: blobPath(560, 210, 150, 80, { wobble: 0.08, seed: 4, points: 10 }), fill: "#ffffff", opacity: 0.22, component: "membrane" }),
      ] },
      { id: "cytoplasm", shapes: [
        shape({ id: "cytoplasm", d: blobPath(640, 330, 386, 254, { wobble: 0.03, seed: 16, points: 22 }), fill: "#eef8f1", opacity: 0.85, component: "cytoplasm" }),
      ] },
      { id: "nucleus", shapes: [
        shape({ id: "nucleus", d: blobPath(500, 300, 116, 106, { wobble: 0.05, seed: 6, points: 16 }), gradient: "nucleus", stroke: "#5a63b0", strokeWidth: 3, component: "nucleus" }),
        shape({ id: "nucleolus", d: blobPath(520, 312, 38, 34, { wobble: 0.1, seed: 9, points: 10 }), fill: "#4d3f8f", component: "nucleus" }),
        shape({ id: "chromatin", d: "M448 268C486 244 470 300 512 282C548 266 540 320 578 306", fill: "none", stroke: "#5963b8", strokeWidth: 4, opacity: 0.6, component: "nucleus" }),
      ] },
      { id: "mitochondria", shapes: [
        shape({ id: "mito-0", d: ellipsePath(766, 220, 58, 30, 24), gradient: "mito", stroke: "#8f4230", strokeWidth: 2.5, component: "mitochondrion" }),
        shape({ id: "mito-0-cristae", d: "M736 232L752 208L768 232L784 208L798 230", fill: "none", stroke: "#f0b8a6", strokeWidth: 3, component: "mitochondrion" }),
        shape({ id: "mito-1", d: ellipsePath(700, 470, 52, 27, -18), gradient: "mito", stroke: "#8f4230", strokeWidth: 2.5, component: "mitochondrion" }),
        shape({ id: "mito-1-cristae", d: "M674 478L688 458L702 478L716 458L728 476", fill: "none", stroke: "#f0b8a6", strokeWidth: 3, component: "mitochondrion" }),
      ] },
      { id: "er", shapes: [
        shape({ id: "er", d: "M582 214C620 186 654 240 692 212C730 184 764 238 802 210", fill: "none", stroke: "#c8b06b", strokeWidth: 8, component: "er" }),
        shape({ id: "er-ribosomes", d: "", fill: "none", component: "er" }),
        ...Array.from({ length: 8 }, (_, index) =>
          shape({ id: `er-dot-${index}`, circle: [590 + index * 28, 210 + (index % 2) * 18, 4] as [number, number, number], fill: "#8a7a2c", component: "er" }),
        ),
      ] },
      { id: "golgi", shapes: [
        shape({ id: "golgi-0", d: "M836 350C866 330 900 330 930 350", fill: "none", stroke: "#c98bb4", strokeWidth: 12, component: "golgi" }),
        shape({ id: "golgi-1", d: "M840 376C868 358 900 358 928 376", fill: "none", stroke: "#b875a2", strokeWidth: 11, component: "golgi" }),
        shape({ id: "golgi-2", d: "M846 400C872 384 902 384 926 400", fill: "none", stroke: "#a76192", strokeWidth: 10, component: "golgi" }),
        shape({ id: "vesicle-a", circle: [944, 340, 10] as [number, number, number], fill: "#d8a8c6", component: "golgi" }),
        shape({ id: "vesicle-b", circle: [826, 408, 8] as [number, number, number], fill: "#d8a8c6", component: "golgi" }),
      ] },
      { id: "ribosomes", shapes: Array.from({ length: 18 }, (_, index) =>
        shape({ id: `ribosome-${index}`, circle: [420 + ((index * 149) % 520), 190 + ((index * 103) % 300), 4.5] as [number, number, number], fill: "#8a7a2c", component: "ribosome" }),
      ) },
    ],
    labels: [
      { id: "membrane", text: "Cell membrane", detail: "the only boundary, and it is selective", at: [300, 300], component: "membrane" },
      { id: "cytoplasm", text: "Cytoplasm", detail: "where the reactions happen", at: [880, 180], component: "cytoplasm" },
      { id: "nucleus", text: "Nucleus", detail: "holds the DNA", at: [500, 250], component: "nucleus" },
      { id: "mitochondrion", text: "Mitochondria", detail: "respiration: glucose to usable energy", at: [772, 214], component: "mitochondrion" },
      { id: "er", text: "Rough ER", detail: "protein folding, studded with ribosomes", at: [700, 208], component: "er" },
      { id: "golgi", text: "Golgi apparatus", detail: "packages and ships the proteins", at: [890, 368], component: "golgi" },
      { id: "ribosome", text: "Ribosomes", detail: "build proteins", at: [560, 500], component: "ribosome" },
    ],
    caption: "schematic: shapes follow the real organelles; nothing here is to scale",
  };
}

// ---------------------------------------------------------------------------
// Heart
// ---------------------------------------------------------------------------

function heartAnatomy(): IllustrationScene {
  return {
    id: "heart-anatomy",
    title: "The heart",
    subtitle: "four chambers, four valves and the two circuits they drive",
    width: 1460,
    height: 690,
    drawOffset: [140, 0],
    content: [440, 70, 1070, 590],
    palette: {
      oxygenated: "#b8424a",
      deoxygenated: "#6a4f8f",
      vessel: "#d9695f",
      vein: "#5b6fb5",
    },
    gradients: [
      { id: "oxygenated", from: "#d9636b", to: "#9c2f38", angle: 140 },
      { id: "deoxygenated", from: "#8f6cb8", to: "#533d78", angle: 140 },
      { id: "aorta", from: "#ef8a7c", to: "#b8433a", angle: 150 },
      { id: "vein", from: "#7f92d6", to: "#455a9e", angle: 150 },
      { id: "muscle", from: "#c8575f", to: "#8f2f3b", angle: 150 },
    ],
    layers: [
      // Great vessels behind the muscle.
      { id: "vessels", shapes: [
        shape({
          id: "aorta",
          d: "M634 300C660 216 640 138 716 108C800 74 882 128 908 196",
          fill: "none",
          stroke: "url(#aorta)",
          strokeWidth: 42,
          component: "aorta",
        }),
        shape({
          id: "aorta-highlight",
          d: "M634 300C660 216 640 138 716 108C800 74 882 128 908 196",
          fill: "none",
          stroke: "#ffd5cd",
          strokeWidth: 8,
          opacity: 0.45,
          component: "aorta",
        }),
        shape({
          id: "pulmonary-artery",
          d: "M572 292C540 210 470 174 404 196C340 218 320 282 336 330",
          fill: "none",
          stroke: "url(#vein)",
          strokeWidth: 34,
          component: "pulmonary-artery",
        }),
        shape({
          id: "vena-cava",
          d: "M448 250C452 186 456 140 470 100",
          fill: "none",
          stroke: "url(#vein)",
          strokeWidth: 30,
          component: "vena-cava",
        }),
        shape({
          id: "pulmonary-veins",
          d: "M742 262C812 236 872 232 916 250M742 300C816 288 878 292 920 312",
          fill: "none",
          stroke: "#d9695f",
          strokeWidth: 18,
          component: "pulmonary-vein",
          opacity: 0.95,
        }),
      ] },
      // The muscle mass: two ventricles that taper to the apex.
      { id: "muscle", shapes: [
        shape({
          id: "ventricles",
          d: "M488 330C500 420 540 512 640 566C736 516 786 424 796 330C720 300 566 300 488 330Z",
          gradient: "muscle",
          stroke: "#75242e",
          strokeWidth: 3,
          component: "ventricles",
        }),
        shape({
          id: "septum",
          d: "M636 322C642 400 642 484 640 560",
          fill: "none",
          stroke: "#7d2b34",
          strokeWidth: 10,
          component: "septum",
          opacity: 0.85,
        }),
        // Left ventricle is the thick-walled one, so it is shaded darker.
        shape({
          id: "left-ventricle",
          d: "M640 336C704 322 774 322 792 334C784 424 736 506 646 556C644 470 640 400 640 336Z",
          gradient: "oxygenated",
          stroke: "#75242e",
          strokeWidth: 2,
          opacity: 0.92,
          component: "left-ventricle",
        }),
        shape({
          id: "right-ventricle",
          d: "M636 336C570 324 504 326 490 336C500 424 544 508 634 556C636 470 636 400 636 336Z",
          gradient: "deoxygenated",
          stroke: "#4c3568",
          strokeWidth: 2,
          opacity: 0.92,
          component: "right-ventricle",
        }),
      ] },
      { id: "atria", shapes: [
        shape({
          id: "left-atrium",
          d: blobPath(742, 286, 84, 56, { wobble: 0.06, seed: 12, points: 12 }),
          gradient: "oxygenated",
          stroke: "#75242e",
          strokeWidth: 2.5,
          component: "left-atrium",
        }),
        shape({
          id: "right-atrium",
          d: blobPath(476, 286, 78, 54, { wobble: 0.07, seed: 14, points: 12 }),
          gradient: "deoxygenated",
          stroke: "#4c3568",
          strokeWidth: 2.5,
          component: "right-atrium",
        }),
        // Valves: two cusps each, drawn as crescents.
        shape({ id: "tricuspid", d: "M520 342C544 366 582 366 610 344", fill: "none", stroke: "#f2e7d2", strokeWidth: 8, component: "valves" }),
        shape({ id: "mitral", d: "M668 344C696 366 734 366 760 342", fill: "none", stroke: "#f2e7d2", strokeWidth: 8, component: "valves" }),
        shape({ id: "aortic-valve", d: "M690 296C704 280 724 280 738 296", fill: "none", stroke: "#f2e7d2", strokeWidth: 7, component: "valves" }),
        shape({ id: "pulmonary-valve", d: "M516 288C528 272 548 272 562 288", fill: "none", stroke: "#f2e7d2", strokeWidth: 7, component: "valves" }),
      ] },
      // Coronary supply on the surface of the muscle.
      { id: "coronary", shapes: [
        shape({
          id: "coronary-artery",
          d: "M648 330C632 390 616 452 588 508M700 356C716 414 736 470 756 512",
          fill: "none",
          stroke: "#e4555b",
          strokeWidth: 5,
          component: "coronary",
          opacity: 0.85,
        }),
      ] },
      { id: "superior-view", shapes: [
        shape({ id: "apex-shine", d: blobPath(620, 470, 90, 60, { wobble: 0.15, seed: 19, points: 10 }), fill: "#ffffff", opacity: 0.12, component: "ventricles" }),
      ] },
    ],
    labels: [
      { id: "aorta", text: "Aorta", detail: "to the body, from the left ventricle", at: [800, 118], component: "aorta" },
      { id: "pulmonary-artery", text: "Pulmonary artery", detail: "to the lungs, from the right ventricle", at: [388, 220], component: "pulmonary-artery" },
      { id: "vena-cava", text: "Vena cava", detail: "returns blood from the body", at: [468, 130], component: "vena-cava" },
      { id: "pulmonary-vein", text: "Pulmonary veins", detail: "return oxygenated blood from the lungs", at: [900, 292], component: "pulmonary-vein" },
      { id: "left-atrium", text: "Left atrium", detail: "receives oxygenated blood", at: [742, 262], component: "left-atrium" },
      { id: "right-atrium", text: "Right atrium", detail: "receives deoxygenated blood", at: [470, 268], component: "right-atrium" },
      { id: "valves", text: "Valves", detail: "one-way, so blood cannot fall back", at: [700, 288], component: "valves" },
      { id: "left-ventricle", text: "Left ventricle", detail: "thickest wall: it pumps to the whole body", at: [716, 420], component: "left-ventricle" },
      { id: "right-ventricle", text: "Right ventricle", detail: "pumps only to the lungs, so its wall is thinner", at: [540, 470], component: "right-ventricle" },
      { id: "septum", text: "Septum", detail: "keeps the two circuits apart", at: [640, 452], component: "septum" },
    ],
    caption: "schematic: chamber and vessel layout follows the real heart; the wall thickness is exaggerated only where it must be seen",
  };
}

// ---------------------------------------------------------------------------
// Leaf cross-section
// ---------------------------------------------------------------------------

function leafCrossSection(): IllustrationScene {
  const left = 210;
  const width = 760;

  const bordered = (y: number, height: number, count: number, fill: string, component: string): IllustrationShape[] =>
    Array.from({ length: count }, (_, index) => {
      const cellWidth = width / count - 5;
      return shape({
        id: `${component}-${index}`,
        d: roundedRectPath(left + index * (width / count) + 2.5, y, cellWidth, height, 8),
        fill,
        stroke: "#3f6a3c",
        strokeWidth: 1.8,
        component,
      });
    });

  const palisade: IllustrationShape[] = [];
  for (let column = 0; column < 11; column += 1) {
    const x = left + 6 + column * 68;
    palisade.push(
      shape({
        id: `palisade-${column}`,
        d: roundedRectPath(x, 232, 58, 128, 12),
        gradient: "mesophyll",
        stroke: "#3f6a3c",
        strokeWidth: 1.8,
        component: "palisade",
      }),
    );
    for (let chloroplast = 0; chloroplast < 3; chloroplast += 1) {
      palisade.push(
        shape({
          id: `palisade-${column}-chloroplast-${chloroplast}`,
          d: ellipsePath(x + 18 + (chloroplast % 2) * 20, 258 + chloroplast * 30, 12, 7, chloroplast % 2 === 0 ? -22 : 18),
          fill: "#3f8f46",
          component: "chloroplast",
        }),
      );
    }
  }

  const spongy: IllustrationShape[] = [];
  for (let index = 0; index < 26; index += 1) {
    const column = index % 13;
    const row = Math.floor(index / 13);
    spongy.push(
      shape({
        id: `spongy-${index}`,
        d: blobPath(left + 24 + column * 58, 400 + row * 56 + (column % 2) * 8, 24, 20, { wobble: 0.12, seed: index + 3, points: 8 }),
        fill: "#cfe9c9",
        stroke: "#4f7a4a",
        strokeWidth: 1.6,
        component: "spongy",
      }),
    );
  }

  return {
    id: "leaf-cross-section",
    title: "Leaf cross-section",
    subtitle: "the layers a gas molecule passes to reach a chloroplast",
    width: 1460,
    height: 660,
    drawOffset: [140, 0],
    content: [270, 60, 1140, 600],
    palette: { epidermis: "#dcefd4", mesophyll: "#a9d69a", vein: "#c9b06b" },
    gradients: [
      { id: "epidermis", from: "#e7f5df", to: "#c9e3bd", angle: 150 },
      { id: "mesophyll", from: "#b9e0aa", to: "#8fc47f", angle: 150 },
      { id: "sky", from: "#dff0fa", to: "#f6fbfd", angle: 90 },
    ],
    layers: [
      { id: "background", shapes: [shape({ id: "bg", d: roundedRectPath(left - 18, 148, width + 36, 392, 16), fill: "#f7fcf7", stroke: "#d7e6d3", strokeWidth: 2 })] },
      { id: "cuticle", shapes: [
        shape({ id: "cuticle", d: `M${left - 18} 194H${left + width + 18}`, fill: "none", stroke: "#e2c98a", strokeWidth: 7, component: "cuticle" }),
        shape({ id: "cuticle-line", d: `M${left - 18} 186H${left + width + 18}`, fill: "none", stroke: "#f0e0b6", strokeWidth: 3, component: "cuticle" }),
      ] },
      { id: "epidermis", shapes: [
        ...bordered(198, 32, 11, "#dcefd4", "upper-epidermis"),
        ...bordered(478, 32, 11, "#cfe6c6", "lower-epidermis"),
      ] },
      { id: "palisade", shapes: palisade },
      { id: "spongy", shapes: spongy },
      { id: "vein", shapes: [
        shape({ id: "bundle", d: blobPath(880, 420, 66, 46, { wobble: 0.05, seed: 17, points: 12 }), fill: "#e6d6a8", stroke: "#b89b5a", strokeWidth: 2.5, component: "vein" }),
        shape({ id: "xylem", d: ellipsePath(866, 406, 16, 13, 12), fill: "#c98d8d", stroke: "#a06666", strokeWidth: 1.6, component: "xylem" }),
        shape({ id: "phloem", d: ellipsePath(894, 432, 15, 12, 12), fill: "#a8c6a0", stroke: "#7f9c78", strokeWidth: 1.6, component: "phloem" }),
      ] },
      { id: "stoma", shapes: [
        shape({ id: "guard-a", d: blobPath(400, 512, 34, 20, { wobble: 0.04, seed: 23, points: 10 }), fill: "#bfe0b3", stroke: "#3f6a3c", strokeWidth: 2, component: "stoma" }),
        shape({ id: "guard-b", d: blobPath(462, 512, 34, 20, { wobble: 0.04, seed: 27, points: 10 }), fill: "#bfe0b3", stroke: "#3f6a3c", strokeWidth: 2, component: "stoma" }),
        shape({ id: "pore", d: ellipsePath(431, 512, 14, 12, 0), fill: "#5b8a56", component: "stoma" }),
      ] },
      { id: "light", shapes: [
        shape({ id: "sunlight-arrow", d: `M${left + 120} 96L${left + 190} 168`, fill: "none", stroke: "#e8b64a", strokeWidth: 6, component: "light" }),
        shape({ id: "sunlight-head", d: `M${left + 190} 168L${left + 168} 162L${left + 178} 148Z`, fill: "#e8b64a", component: "light" }),
        shape({ id: "co2-arrow", d: `M100 520L${left - 30} 512`, fill: "none", stroke: "#7f9cc9", strokeWidth: 5, component: "gas" }),
        shape({ id: "o2-arrow", d: `M${left - 30} 432L100 424`, fill: "none", stroke: "#6fae8a", strokeWidth: 5, component: "gas" }),
      ] },
    ],
    annotations: [
      { id: "sunlight", text: "light", x: left + 140, y: 88, size: 15 },
      { id: "co2", text: "CO2 in", x: 96, y: 544, size: 15, anchor: "middle" },
      { id: "o2", text: "O2 out", x: 96, y: 410, size: 15, anchor: "middle" },
    ],
    labels: [
      { id: "cuticle", text: "Cuticle", detail: "waxy, so water does not escape", at: [840, 192], component: "cuticle" },
      { id: "upper-epidermis", text: "Upper epidermis", detail: "a clear protective layer that passes light", at: [320, 214], component: "upper-epidermis" },
      { id: "palisade", text: "Palisade mesophyll", detail: "packed with chloroplasts: most photosynthesis happens here", at: [420, 300], component: "palisade" },
      { id: "chloroplast", text: "Chloroplasts", detail: "where light is captured", at: [700, 262], component: "chloroplast" },
      { id: "spongy", text: "Spongy mesophyll", detail: "gaps let carbon dioxide move through", at: [560, 432], component: "spongy" },
      { id: "vein", text: "Vein", detail: "xylem brings water, phloem takes sugar away", at: [890, 404], component: "vein" },
      { id: "stoma", text: "Stoma", detail: "guard cells open and close the pore", at: [431, 512], component: "stoma" },
      { id: "lower-epidermis", text: "Lower epidermis", detail: "fewer stomata on the underside of a leaf", at: [640, 494], component: "lower-epidermis" },
    ],
    caption: "schematic: a section through a leaf, with the cell shapes drawn from a microscope view rather than to scale",
  };
}

// ---------------------------------------------------------------------------
// Water cycle (still and animated)
// ---------------------------------------------------------------------------

function waterCycle(animated: boolean): IllustrationScene {
  const cloud = (cx: number, cy: number, scale: number, seed: number): string =>
    [
      blobPath(cx - 46 * scale, cy, 44 * scale, 30 * scale, { wobble: 0.1, seed, points: 10 }),
      blobPath(cx + 10 * scale, cy - 14 * scale, 52 * scale, 34 * scale, { wobble: 0.1, seed: seed + 1, points: 10 }),
      blobPath(cx + 58 * scale, cy + 4 * scale, 38 * scale, 26 * scale, { wobble: 0.1, seed: seed + 2, points: 10 }),
    ].join(" ");

  return {
    id: animated ? "water-cycle-animated" : "water-cycle",
    title: animated ? "The water cycle, stage by stage" : "The water cycle",
    subtitle: "nothing is created and nothing is destroyed: the same water moves",
    width: 1460,
    height: 700,
    drawOffset: [140, 0],
    content: [310, 50, 1150, 650],
    palette: { water: "#3f7fb5", sky: "#bfe0f2", land: "#8fae86" },
    gradients: [
      { id: "sky", from: "#d9eefb", to: "#f4fbff", angle: 90 },
      { id: "sea", from: "#5fa3cf", to: "#2f628f", angle: 90 },
      { id: "rock", from: "#a8b39a", to: "#6f7a63", angle: 120 },
      { id: "snow", from: "#ffffff", to: "#cfe0ea", angle: 120 },
    ],
    layers: [
      { id: "sky", shapes: [shape({ id: "sky", d: roundedRectPath(180, 60, 820, 580, 24), gradient: "sky" })] },
      { id: "sun", shapes: [
        shape({ id: "sun", circle: [890, 148, 46] as [number, number, number], gradient: "sun", component: "sun" }),
        ...Array.from({ length: 8 }, (_, index) => {
          const angle = (index / 8) * Math.PI * 2;
          return shape({
            id: `ray-${index}`,
            d: `M${(890 + Math.cos(angle) * 56).toFixed(1)} ${(148 + Math.sin(angle) * 56).toFixed(1)}L${(890 + Math.cos(angle) * 78).toFixed(1)} ${(148 + Math.sin(angle) * 78).toFixed(1)}`,
            fill: "none",
            stroke: "#f0b93f",
            strokeWidth: 5,
            component: "sun",
          });
        }),
      ] },
      { id: "land", shapes: [
        shape({ id: "mountains", d: polygonPath([[240, 470], [360, 250], [470, 400], [560, 292], [700, 470]]), gradient: "rock", component: "land" }),
        shape({ id: "snowcap-a", d: polygonPath([[330, 300], [360, 250], [392, 302], [362, 296]]), gradient: "snow", component: "land" }),
        shape({ id: "snowcap-b", d: polygonPath([[532, 344], [560, 292], [590, 346], [562, 340]]), gradient: "snow", component: "land" }),
        shape({ id: "hills", d: bandPath(180, 470, 520, 60, { seed: 9, amplitude: 14 }), fill: "#9ab894", component: "land" }),
      ] },
      { id: "sea", shapes: [
        shape({ id: "sea", d: bandPath(180, 560, 820, 80, { seed: 4, amplitude: 8 }), gradient: "sea", component: "sea" }),
        ...Array.from({ length: 6 }, (_, index) =>
          shape({
            id: `wave-${index}`,
            d: `M${260 + index * 110} ${600 + (index % 2) * 14}C${286 + index * 110} ${588 + (index % 2) * 14} ${312 + index * 110} ${612 + (index % 2) * 14} ${338 + index * 110} ${600 + (index % 2) * 14}`,
            fill: "none",
            stroke: "#bcdcef",
            strokeWidth: 3,
            component: "sea",
            opacity: 0.8,
          }),
        ),
      ] },
      { id: "clouds", shapes: [
        shape({ id: "cloud-a", d: cloud(470, 190, 1, 31), fill: "#ffffff", stroke: "#cfe3ef", strokeWidth: 2, component: "cloud" }),
        shape({ id: "cloud-b", d: cloud(268, 232, 0.7, 41), fill: "#ffffff", stroke: "#cfe3ef", strokeWidth: 2, component: "cloud" }),
        shape({ id: "cloud-c", d: cloud(760, 250, 0.62, 51), fill: "#eef6fb", stroke: "#cfe3ef", strokeWidth: 2, component: "cloud" }),
      ] },
      { id: "rain", shapes: Array.from({ length: 12 }, (_, index) =>
        shape({
          id: `drop-${index}`,
          d: `M${420 + (index % 6) * 26} ${238 + Math.floor(index / 6) * 26}L${412 + (index % 6) * 26} ${272 + Math.floor(index / 6) * 26}`,
          fill: "none",
          stroke: "#5f8fc4",
          strokeWidth: 4,
          component: "rain",
        }),
      ) },
      { id: "arrows", shapes: [
        shape({ id: "evaporation", d: "M700 552C700 470 716 400 748 330", fill: "none", stroke: "#e08a4a", strokeWidth: 6, component: "evaporation" }),
        shape({ id: "evaporation-head", d: "M748 330L730 348L756 356Z", fill: "#e08a4a", component: "evaporation" }),
        shape({ id: "runoff", d: "M470 470C440 506 400 540 340 566", fill: "none", stroke: "#4a86c0", strokeWidth: 5, component: "runoff" }),
        shape({ id: "transpiration", d: "M360 380C356 336 372 300 396 274", fill: "none", stroke: "#6aa86a", strokeWidth: 5, component: "transpiration" }),
      ] },
    ],
    stages: animated
      ? [
          { id: "evaporation", label: "1. Evaporation", detail: "the sun heats the surface, and water leaves as vapour", components: ["sea", "sun", "evaporation"] },
          { id: "transpiration", label: "2. Transpiration", detail: "plants release water vapour through their leaves", components: ["land", "transpiration"] },
          { id: "condensation", label: "3. Condensation", detail: "vapour cools as it rises and forms cloud droplets", components: ["cloud"] },
          { id: "precipitation", label: "4. Precipitation", detail: "droplets join until they are heavy enough to fall", components: ["rain", "cloud"] },
          { id: "collection", label: "5. Collection", detail: "the water arrives in rivers and the sea, and starts again", components: ["runoff", "sea", "land"] },
        ]
      : undefined,
    labels: [
      { id: "sun", text: "Sun", detail: "the energy that drives the cycle", at: [890, 122], component: "sun" },
      { id: "evaporation", text: "Evaporation", detail: "liquid water becomes vapour", at: [704, 470], component: "evaporation" },
      { id: "transpiration", text: "Transpiration", detail: "water leaves the plant through the leaves", at: [372, 330], component: "transpiration" },
      { id: "condensation", text: "Condensation", detail: "vapour becomes droplets: this is the cloud", at: [470, 168], component: "cloud" },
      { id: "rain", text: "Precipitation", detail: "rain, snow, sleet or hail", at: [450, 272], component: "rain" },
      { id: "runoff", text: "Runoff", detail: "water returns to rivers and the sea", at: [400, 540], component: "runoff" },
      { id: "sea", text: "Collection", detail: "the ocean holds most of Earth's water", at: [640, 596], component: "sea" },
    ],
    caption: "conceptual: the stages and their order are right; the proportions of the landscape are not",
  };
}

// ---------------------------------------------------------------------------
// World map
// ---------------------------------------------------------------------------

interface Landmass {
  id: string;
  label: string;
  points: Array<[number, number]>;
  tint: string;
}

const LANDMASSES: Landmass[] = [
  {
    id: "north-america",
    label: "North America",
    tint: "#9fbf8f",
    points: [[0.06, 0.30], [0.10, 0.22], [0.18, 0.17], [0.25, 0.19], [0.28, 0.25], [0.25, 0.30], [0.21, 0.31], [0.20, 0.37], [0.16, 0.40], [0.13, 0.35], [0.08, 0.34]],
  },
  {
    id: "south-america",
    label: "South America",
    tint: "#8fb585",
    points: [[0.245, 0.44], [0.30, 0.42], [0.335, 0.47], [0.32, 0.56], [0.29, 0.64], [0.265, 0.66], [0.245, 0.58], [0.235, 0.50]],
  },
  {
    id: "europe",
    label: "Europe",
    tint: "#adc79a",
    points: [[0.47, 0.235], [0.53, 0.205], [0.585, 0.225], [0.60, 0.265], [0.565, 0.295], [0.505, 0.295], [0.475, 0.275]],
  },
  {
    id: "africa",
    label: "Africa",
    tint: "#c9b878",
    points: [[0.475, 0.34], [0.53, 0.315], [0.575, 0.35], [0.58, 0.42], [0.555, 0.50], [0.525, 0.575], [0.495, 0.60], [0.47, 0.52], [0.455, 0.44], [0.46, 0.38]],
  },
  {
    id: "asia",
    label: "Asia",
    tint: "#a5bf92",
    points: [[0.60, 0.20], [0.68, 0.155], [0.78, 0.165], [0.845, 0.21], [0.86, 0.265], [0.815, 0.305], [0.755, 0.325], [0.685, 0.315], [0.635, 0.285], [0.605, 0.245]],
  },
  {
    id: "india",
    label: "India",
    tint: "#b7cf9d",
    points: [[0.715, 0.325], [0.755, 0.33], [0.752, 0.385], [0.725, 0.405], [0.705, 0.36]],
  },
  {
    id: "australia",
    label: "Australia",
    tint: "#c4a97e",
    points: [[0.775, 0.525], [0.835, 0.505], [0.875, 0.545], [0.855, 0.60], [0.80, 0.605], [0.775, 0.565]],
  },
  {
    id: "antarctica",
    label: "Antarctica",
    tint: "#e6eef2",
    points: [[0.06, 0.70], [0.30, 0.685], [0.55, 0.70], [0.80, 0.685], [0.94, 0.70], [0.94, 0.76], [0.06, 0.76]],
  },
  {
    id: "greenland",
    label: "Greenland",
    tint: "#dbe7ea",
    points: [[0.245, 0.115], [0.30, 0.09], [0.335, 0.13], [0.305, 0.18], [0.255, 0.165]],
  },
];

function projectLand(x: number, y: number): [number, number] {
  const left = 250;
  const top = 100;
  const width = 700;
  const height = 470;
  return [left + x * width, top + y * height];
}

function worldMap(): IllustrationScene {
  const landShapes: IllustrationShape[] = [];
  for (const land of LANDMASSES) {
    landShapes.push(
      shape({
        id: land.id,
        d: polygonPath(land.points.map(([x, y]) => projectLand(x, y))),
        fill: land.tint,
        stroke: "#5f7256",
        strokeWidth: 1.6,
        component: land.id,
      }),
    );
  }
  return {
    id: "world-map",
    title: "The world",
    subtitle: "oceans, continents and the lines that organise them",
    width: 1460,
    height: 700,
    drawOffset: [140, 0],
    content: [365, 80, 1115, 590],
    palette: { sea: "#cfe6f4", land: "#9fbf8f" },
    gradients: [{ id: "sea", from: "#e3f1fa", to: "#b9d8ec", angle: 160 }],
    layers: [
      { id: "ocean", shapes: [shape({ id: "ocean", d: roundedRectPath(232, 88, 736, 496, 18), gradient: "sea", stroke: "#a9c6da", strokeWidth: 2 })] },
      { id: "graticule", shapes: [
        ...[-60, -30, 0, 30, 60].map((latitude, index) =>
          shape({
            id: `latitude-${index}`,
            d: `M232 ${(88 + 496 * ((90 - latitude) / 180)).toFixed(1)}H968`,
            fill: "none",
            stroke: latitude === 0 ? "#8fa9bd" : "#bcd4e4",
            strokeWidth: latitude === 0 ? 2 : 1.2,
            component: latitude === 0 ? "equator" : undefined,
          }),
        ),
        ...[-120, -60, 0, 60, 120].map((longitude, index) =>
          shape({
            id: `longitude-${index}`,
            d: `M${(232 + 736 * ((longitude + 180) / 360)).toFixed(1)} 88V584`,
            fill: "none",
            stroke: "#bcd4e4",
            strokeWidth: 1.2,
          }),
        ),
      ] },
      { id: "land", shapes: landShapes },
      // A little terrain: highland hatching on the big ranges.
      { id: "terrain", shapes: [
        shape({ id: "himalaya", d: "M700 300L724 272L748 302L772 276L790 306", fill: "none", stroke: "#6f7f5f", strokeWidth: 3, opacity: 0.8, component: "asia" }),
        shape({ id: "andes", d: "M480 470C486 440 490 410 486 386", fill: "none", stroke: "#6f7f5f", strokeWidth: 3, opacity: 0.8, component: "south-america" }),
        shape({ id: "sahara", d: ellipsePath(600, 400, 54, 28, -8), fill: "#e2cf9a", opacity: 0.75, component: "africa" }),
      ] },
      { id: "ocean-text", shapes: [] },
    ],
    annotations: [
      { id: "equator", text: "Equator", x: 690, y: 316, size: 13, anchor: "start" },
      { id: "tropic-n", text: "Tropic of Cancer", x: 250, y: 240, size: 12, anchor: "start" },
      { id: "tropic-s", text: "Tropic of Capricorn", x: 250, y: 400, size: 12, anchor: "start" },
    ],
    labels: LANDMASSES.filter((land) => land.id !== "greenland").map((land) => {
      const points = land.points.map(([x, y]) => projectLand(x, y));
      const cx = points.reduce((sum, point) => sum + point[0], 0) / points.length;
      const cy = points.reduce((sum, point) => sum + point[1], 0) / points.length;
      return { id: land.id, text: land.label, at: [cx, cy] as [number, number], component: land.id };
    }),
    caption: "schematic: continent outlines are simplified; this is a map for orientation, not for measuring",
  };
}

// ---------------------------------------------------------------------------
// Skin layers
// ---------------------------------------------------------------------------

function skinLayers(): IllustrationScene {
  return {
    id: "skin-layers",
    title: "Layers of the skin",
    subtitle: "a waterproof shield, a working layer, and a fat store underneath",
    width: 1460,
    height: 680,
    drawOffset: [140, 0],
    content: [370, 110, 1090, 640],
    palette: { epidermis: "#e8c9b4", dermis: "#e3a98f", hypodermis: "#f2dca8" },
    gradients: [
      { id: "epidermis", from: "#f4d9c6", to: "#e0b49b", angle: 120 },
      { id: "dermis", from: "#eeb69c", to: "#cf8b74", angle: 120 },
      { id: "hypodermis", from: "#f8e8b8", to: "#e6cf8e", angle: 120 },
    ],
    layers: [
      { id: "epidermis", shapes: [
        shape({ id: "epidermis", d: roundedRectPath(240, 130, 700, 130, 10), gradient: "epidermis", stroke: "#b98c74", strokeWidth: 2, component: "epidermis" }),
        ...Array.from({ length: 12 }, (_, index) =>
          shape({
            id: `squame-${index}`,
            d: ellipsePath(276 + index * 57, 168 + (index % 3) * 26, 26, 15, (index % 5) * 12),
            fill: "#f8e3d4",
            stroke: "#c69a83",
            strokeWidth: 1.4,
            component: "epidermis",
          }),
        ),
        shape({ id: "keratin", d: "M240 138H940", fill: "none", stroke: "#fdf1e6", strokeWidth: 8, component: "epidermis" }),
      ] },
      { id: "dermis", shapes: [
        shape({ id: "dermis", d: roundedRectPath(240, 260, 700, 210, 8), gradient: "dermis", stroke: "#a86f57", strokeWidth: 2, component: "dermis" }),
        // Collagen bundles: the wavy fibres that give skin its stretch.
        ...Array.from({ length: 7 }, (_, index) =>
          shape({
            id: `collagen-${index}`,
            d: `M250 ${292 + index * 24}C330 ${272 + index * 24} 400 ${312 + index * 24} 480 ${292 + index * 24}C560 ${272 + index * 24} 640 ${312 + index * 24} 720 ${292 + index * 24}C800 ${272 + index * 24} 870 ${308 + index * 24} 930 ${290 + index * 24}`,
            fill: "none",
            stroke: "#c98a72",
            strokeWidth: 2.4,
            opacity: 0.55,
            component: "dermis",
          }),
        ),
      ] },
      { id: "structures", shapes: [
        // Hair follicle with shaft, sebaceous gland and root.
        shape({ id: "follicle", d: "M520 130C516 220 540 280 566 320C590 356 596 392 592 420", fill: "none", stroke: "#8a5a3c", strokeWidth: 8, component: "follicle" }),
        shape({ id: "hair", d: "M520 130C512 96 500 70 484 48", fill: "none", stroke: "#6f452c", strokeWidth: 6, component: "follicle" }),
        shape({ id: "sebaceous", d: blobPath(552, 244, 34, 22, { wobble: 0.1, seed: 33, points: 10 }), fill: "#f0d9a2", stroke: "#c2a468", strokeWidth: 1.8, component: "follicle" }),
        // Sweat gland, coiled in the dermis, duct up through the epidermis.
        shape({ id: "gland", d: blobPath(760, 380, 34, 24, { wobble: 0.12, seed: 37, points: 12 }), fill: "#b9d3e0", stroke: "#7f9daf", strokeWidth: 2, component: "gland" }),
        shape({ id: "duct", d: "M760 356C756 316 748 288 730 258C716 234 712 200 716 168C718 148 720 140 722 130", fill: "none", stroke: "#7f9daf", strokeWidth: 4, component: "gland" }),
        shape({ id: "nerve", d: "M300 420C360 400 400 424 452 404", fill: "none", stroke: "#e8d06a", strokeWidth: 5, component: "nerve" }),
        shape({ id: "nerve-ending", d: ellipsePath(296, 420, 14, 9, 12), fill: "#e8d06a", component: "nerve" }),
        shape({ id: "vessel", d: "M880 470C860 430 880 396 906 372C930 350 940 320 936 292", fill: "none", stroke: "#d0575b", strokeWidth: 6, component: "vessel" }),
      ] },
      { id: "hypodermis", shapes: [
        shape({ id: "hypodermis", d: roundedRectPath(240, 470, 700, 150, 8), gradient: "hypodermis", stroke: "#c4a768", strokeWidth: 2, component: "hypodermis" }),
        ...Array.from({ length: 14 }, (_, index) =>
          shape({
            id: `fat-${index}`,
            circle: [280 + (index % 7) * 94, 510 + Math.floor(index / 7) * 62, 24] as [number, number, number],
            fill: "#f7ecc4",
            stroke: "#d9c48a",
            strokeWidth: 1.6,
            component: "hypodermis",
          }),
        ),
      ] },
    ],
    labels: [
      { id: "epidermis", text: "Epidermis", detail: "waterproof, and it replaces itself constantly", at: [560, 168], component: "epidermis" },
      { id: "follicle", text: "Hair follicle", detail: "the shaft grows from here; sebum keeps it supple", at: [540, 250], component: "follicle" },
      { id: "dermis", text: "Dermis", detail: "nerves, glands and blood vessels live here", at: [420, 352], component: "dermis" },
      { id: "nerve", text: "Nerve ending", detail: "what lets you feel touch and temperature", at: [308, 416], component: "nerve" },
      { id: "gland", text: "Sweat gland", detail: "coils in the dermis and opens at the surface", at: [760, 372], component: "gland" },
      { id: "vessel", text: "Blood vessel", detail: "feeds the skin and controls heat loss", at: [906, 372], component: "vessel" },
      { id: "hypodermis", text: "Hypodermis", detail: "fat: insulation and a store of energy", at: [620, 540], component: "hypodermis" },
    ],
    caption: "schematic: the layers are in the right order and proportion; the cells are drawn larger than life",
  };
}

// ---------------------------------------------------------------------------
// Earth's layers
// ---------------------------------------------------------------------------

function earthLayers(): IllustrationScene {
  const cx = 600;
  const cy = 350;
  return {
    id: "earth-layers",
    title: "Inside the Earth",
    subtitle: "a cross-section to the centre, 6,371 km down",
    width: 1460,
    height: 700,
    drawOffset: [140, 0],
    content: [370, 70, 1090, 650],
    palette: { crust: "#4e8a5e", mantle: "#b4653a", outer: "#e0913a", inner: "#f5e2a8" },
    gradients: [
      { id: "crust", from: "#5fa06f", to: "#3d6f4a", angle: 130 },
      { id: "mantle", from: "#cf7c4a", to: "#93502d", angle: 130 },
      { id: "outer", from: "#f0a63f", to: "#c26a1a", angle: 130 },
      { id: "inner", from: "#fff2c9", to: "#e0b04a", angle: 130 },
      { id: "quench", from: "#f6fbff", to: "#d8e8f2", angle: 130 },
    ],
    layers: [
      { id: "space", shapes: [shape({ id: "space", d: roundedRectPath(240, 80, 700, 560, 22), fill: "#08131f" })] },
      { id: "globe", shapes: [
        shape({ id: "crust", circle: [cx, cy, 236] as [number, number, number], gradient: "crust", component: "crust" }),
        shape({ id: "mantle", circle: [cx, cy, 214] as [number, number, number], gradient: "mantle", component: "mantle" }),
        shape({ id: "outer-core", circle: [cx, cy, 118] as [number, number, number], gradient: "outer", component: "outer-core" }),
        shape({ id: "inner-core", circle: [cx, cy, 44] as [number, number, number], gradient: "inner", component: "inner-core" }),
        // Convection hints in the mantle: the reason plates move.
        ...Array.from({ length: 8 }, (_, index) => {
          const angle = (index / 8) * Math.PI * 2;
          return shape({
            id: `convection-${index}`,
            d: `M${(cx + Math.cos(angle) * 130).toFixed(1)} ${(cy + Math.sin(angle) * 130).toFixed(1)}L${(cx + Math.cos(angle) * 190).toFixed(1)} ${(cy + Math.sin(angle) * 190).toFixed(1)}`,
            fill: "none",
            stroke: "#f0b57a",
            strokeWidth: 2.5,
            opacity: 0.4,
            component: "mantle",
          });
        }),
        shape({ id: "globe-shine", d: ellipsePath(cx - 90, cy - 120, 70, 46, -28), fill: "#ffffff", opacity: 0.12, component: "crust" }),
      ] },
    ],
    annotations: [
      { id: "depth-crust", text: "0-70 km", x: 858, y: 152, size: 13, anchor: "start" },
      { id: "depth-mantle", text: "70-2,900 km", x: 858, y: 232, size: 13, anchor: "start" },
      { id: "depth-outer", text: "2,900-5,150 km", x: 858, y: 330, size: 13, anchor: "start" },
      { id: "depth-inner", text: "5,150-6,371 km", x: 858, y: 424, size: 13, anchor: "start" },
    ],
    labels: [
      { id: "crust", text: "Crust", detail: "proportionally thinner than an apple's skin", at: [cx + 210, cy - 100], component: "crust" },
      { id: "mantle", text: "Mantle", detail: "solid rock that flows about a centimetre a year", at: [cx - 150, cy + 120], component: "mantle" },
      { id: "outer-core", text: "Outer core", detail: "liquid iron; its motion makes the magnetic field", at: [cx + 90, cy + 60], component: "outer-core" },
      { id: "inner-core", text: "Inner core", detail: "solid iron at about 5,400 degrees", at: [cx, cy], component: "inner-core" },
    ],
    caption: "scale model: the shells are drawn in the right proportion to each other",
  };
}

// ---------------------------------------------------------------------------
// Solids (fallback for the 3D scene)
// ---------------------------------------------------------------------------

function solids(): IllustrationScene {
  return {
    id: "solids",
    title: "Solids",
    subtitle: "the same volume, different surface",
    width: 1460,
    height: 620,
    drawOffset: [140, 0],
    content: [430, 140, 1050, 600],
    palette: { cube: "#6d9dc5", sphere: "#c58a6d", cone: "#8c6dc5", pyramid: "#7dc58a" },
    gradients: [
      { id: "cube", from: "#a8cbe4", to: "#4f7fa8", angle: 140 },
      { id: "sphere", from: "#e8bda6", to: "#a3674a", angle: 140 },
      { id: "cone", from: "#bda8e0", to: "#6b4f9c", angle: 140 },
      { id: "pyramid", from: "#a8dfb5", to: "#4f9a68", angle: 140 },
    ],
    layers: [
      { id: "cube", shapes: [
        shape({ id: "cube-top", d: polygonPath([[380, 190], [470, 150], [560, 190], [470, 230]], false), fill: "#c3dcee", stroke: "#3f6d92", strokeWidth: 2, component: "cube" }),
        shape({ id: "cube-left", d: polygonPath([[380, 190], [470, 230], [470, 380], [380, 340]], false), gradient: "cube", stroke: "#3f6d92", strokeWidth: 2, component: "cube" }),
        shape({ id: "cube-right", d: polygonPath([[470, 230], [560, 190], [560, 340], [470, 380]], false), fill: "#7fa8c6", stroke: "#3f6d92", strokeWidth: 2, component: "cube" }),
      ] },
      { id: "sphere", shapes: [
        shape({ id: "sphere", circle: [740, 280, 92] as [number, number, number], gradient: "sphere", component: "sphere" }),
        shape({ id: "sphere-shine", d: ellipsePath(706, 240, 30, 18, -30), fill: "#ffffff", opacity: 0.35, component: "sphere" }),
      ] },
      { id: "cone", shapes: [
        shape({ id: "cone-body", d: "M300 460C300 500 380 520 420 520C460 520 540 500 540 460L420 250Z", gradient: "cone", stroke: "#5b4283", strokeWidth: 2, component: "cone" }),
        shape({ id: "cone-base", d: ellipsePath(420, 500, 120, 26, 0), fill: "#a893cc", stroke: "#5b4283", strokeWidth: 2, component: "cone" }),
      ] },
      { id: "pyramid", shapes: [
        shape({ id: "pyramid-left", d: polygonPath([[740, 460], [820, 470], [820, 520], [740, 510]], false), fill: "#a8dfb5", stroke: "#3f7a52", strokeWidth: 2, component: "pyramid" }),
        shape({ id: "pyramid-right", d: polygonPath([[820, 470], [900, 458], [900, 508], [820, 520]], false), fill: "#5fa878", stroke: "#3f7a52", strokeWidth: 2, component: "pyramid" }),
        shape({ id: "pyramid-front", d: polygonPath([[740, 460], [820, 470], [820, 300]], false), gradient: "pyramid", stroke: "#3f7a52", strokeWidth: 2, component: "pyramid" }),
        shape({ id: "pyramid-back", d: polygonPath([[820, 470], [900, 458], [820, 300]], false), fill: "#8ccf9c", stroke: "#3f7a52", strokeWidth: 2, component: "pyramid" }),
      ] },
    ],
    annotations: [
      { id: "cube-volume", text: "V = s³   A = 6s²", x: 470, y: 580, size: 15, anchor: "middle" },
      { id: "sphere-volume", text: "V = 4/3 πr³", x: 740, y: 430, size: 15, anchor: "middle" },
    ],
    labels: [
      { id: "cube", text: "Cube", detail: "6 square faces, 12 edges, 8 corners", at: [470, 300], component: "cube" },
      { id: "sphere", text: "Sphere", detail: "every point the same distance from the centre", at: [740, 280], component: "sphere" },
      { id: "cone", text: "Cone", detail: "a third of the cylinder that would hold it", at: [420, 400], component: "cone" },
      { id: "pyramid", text: "Pyramid", detail: "a square base and four triangular faces", at: [820, 400], component: "pyramid" },
    ],
    caption: "scale drawing: the formulas are printed as written, so the numbers can be checked by hand",
  };
}

// ---------------------------------------------------------------------------
// Solar system (fallback for the 3D scene)
// ---------------------------------------------------------------------------

function solarSystem(): IllustrationScene {
  const cx = 600;
  const cy = 380;
  const planets: Array<{ id: string; label: string; radius: number; orbit: number; color: string; angle: number }> = [
    { id: "mercury", label: "Mercury", radius: 6, orbit: 84, color: "#a9a29b", angle: 20 },
    { id: "venus", label: "Venus", radius: 9, orbit: 118, color: "#e0c17a", angle: 95 },
    { id: "earth", label: "Earth", radius: 10, orbit: 156, color: "#4a86c8", angle: 168 },
    { id: "mars", label: "Mars", radius: 8, orbit: 196, color: "#c1683f", angle: 240 },
    { id: "jupiter", label: "Jupiter", radius: 22, orbit: 262, color: "#cbb18f", angle: 310 },
  ];
  return {
    id: "solar-system",
    title: "The solar system",
    subtitle: "orbits to scale in shape, not in distance",
    width: 1460,
    height: 700,
    drawOffset: [140, 0],
    content: [370, 60, 1090, 660],
    palette: { sun: "#f7d67a" },
    gradients: [{ id: "sun", from: "#ffe9a8", to: "#e8a92c", angle: 130 }],
    layers: [
      { id: "space", shapes: [shape({ id: "space", d: roundedRectPath(240, 70, 700, 580, 22), fill: "#060c16" })] },
      { id: "orbits", shapes: planets.map((planet) =>
        shape({ id: `orbit-${planet.id}`, d: ellipsePath(cx, cy, planet.orbit, planet.orbit * 0.82, 0), fill: "none", stroke: "#2f4257", strokeWidth: 1.6, component: `orbit-${planet.id}` }),
      ) },
      { id: "sun", shapes: [
        shape({ id: "sun", circle: [cx, cy, 56] as [number, number, number], gradient: "sun", component: "sun" }),
        ...Array.from({ length: 12 }, (_, index) => {
          const angle = (index / 12) * Math.PI * 2;
          return shape({
            id: `sun-ray-${index}`,
            d: `M${(cx + Math.cos(angle) * 64).toFixed(1)} ${(cy + Math.sin(angle) * 64).toFixed(1)}L${(cx + Math.cos(angle) * 82).toFixed(1)} ${(cy + Math.sin(angle) * 82).toFixed(1)}`,
            fill: "none",
            stroke: "#f0c14a",
            strokeWidth: 4,
            component: "sun",
            opacity: 0.8,
          });
        }),
      ] },
      { id: "planets", shapes: planets.map((planet) => {
        const angle = (planet.angle * Math.PI) / 180;
        return shape({
          id: planet.id,
          circle: [cx + Math.cos(angle) * planet.orbit, cy + Math.sin(angle) * planet.orbit * 0.82, planet.radius] as [number, number, number],
          fill: planet.color,
          component: planet.id,
        });
      }) },
    ],
    labels: [
      { id: "sun", text: "Sun", detail: "99.8 percent of the mass of the system", at: [cx, cy - 40], component: "sun" },
      ...planets.map((planet) => {
        const angle = (planet.angle * Math.PI) / 180;
        return {
          id: planet.id,
          text: planet.label,
          at: [cx + Math.cos(angle) * planet.orbit, cy + Math.sin(angle) * planet.orbit * 0.82] as [number, number],
          component: planet.id,
        };
      }),
    ],
    caption: "conceptual: orbit shapes are right; distances and sizes are compressed so the planets can be seen",
  };
}

// ---------------------------------------------------------------------------
// Geometry construction and a molecule
// ---------------------------------------------------------------------------

function geometryConstruction(): IllustrationScene {
  return {
    id: "geometry-construction",
    title: "A triangle, measured",
    subtitle: "every angle and side is labelled, so the numbers can be checked",
    width: 1460,
    height: 640,
    drawOffset: [140, 0],
    content: [470, 170, 1000, 500],
    palette: { ink: "#1f2b33", accent: "#c25a4a" },
    gradients: [{ id: "fill", from: "#dfeef6", to: "#b7d4e6", angle: 140 }],
    layers: [
      { id: "triangle", shapes: [
        shape({ id: "triangle", d: polygonPath([[400, 470], [800, 470], [520, 200]], false), gradient: "fill", stroke: "#2f4a5c", strokeWidth: 3, component: "triangle" }),
        // Construction marks: a base line, the altitude feet and the vertices,
        // because a measured triangle is drawn the way a compass draws it.
        shape({ id: "base-line", d: "M380 500H820", fill: "none", stroke: "#7f8f9a", strokeWidth: 1.4, component: "triangle" }),
        shape({ id: "height-foot", d: "M504 470H520V454", fill: "none", stroke: "#7f8f9a", strokeWidth: 1.4, component: "height" }),
        shape({ id: "vertex-a", circle: [400, 470, 4] as [number, number, number], fill: "#2f4a5c", component: "triangle" }),
        shape({ id: "vertex-b", circle: [800, 470, 4] as [number, number, number], fill: "#2f4a5c", component: "triangle" }),
        shape({ id: "vertex-c", circle: [520, 200, 4] as [number, number, number], fill: "#2f4a5c", component: "triangle" }),
        shape({ id: "angle-a", d: "M452 470A52 52 0 0 0 424 424", fill: "none", stroke: "#c25a4a", strokeWidth: 3, component: "angles" }),
        shape({ id: "angle-b", d: "M748 470A52 52 0 0 0 782 434", fill: "none", stroke: "#c25a4a", strokeWidth: 3, component: "angles" }),
        shape({ id: "angle-c", d: "M492 234A44 44 0 0 1 552 232", fill: "none", stroke: "#c25a4a", strokeWidth: 3, component: "angles" }),
        shape({ id: "height", d: "M520 200V470", fill: "none", stroke: "#7f8f9a", strokeWidth: 2, component: "height" }),
      ] },
    ],
    annotations: [
      { id: "side-ac", text: "8.1 cm", x: 430, y: 322, size: 16, anchor: "middle" },
      { id: "side-bc", text: "12.0 cm", x: 600, y: 500, size: 16, anchor: "middle" },
      { id: "side-ab", text: "9.4 cm", x: 690, y: 322, size: 16, anchor: "middle" },
      { id: "angle-a", text: "36.9°", x: 452, y: 446, size: 15, anchor: "middle" },
      { id: "angle-b", text: "48.1°", x: 748, y: 446, size: 15, anchor: "middle" },
      { id: "angle-c", text: "95.0°", x: 522, y: 240, size: 15, anchor: "middle" },
    ],
    labels: [
      { id: "perimeter", text: "Perimeter", detail: "8.1 + 12.0 + 9.4 = 29.5 cm", at: [600, 470], component: "triangle" },
      { id: "area", text: "Area", detail: "half the base times the height: 0.5 x 12.0 x 3.6 = 21.6 cm2", at: [520, 300], component: "height" },
    ],
    caption: "measured drawing: the labels are the computed values, so the shape can be checked against them",
  };
}

function moleculeWater(): IllustrationScene {
  return {
    id: "molecule-water",
    title: "Water",
    subtitle: "bent, not straight, and that is why water is polar",
    width: 1460,
    height: 620,
    drawOffset: [140, 0],
    content: [500, 150, 900, 470],
    palette: { oxygen: "#d4453f", hydrogen: "#e8eef2" },
    gradients: [
      { id: "oxygen", from: "#ef8a84", to: "#b32f2a", angle: 135 },
      { id: "hydrogen", from: "#ffffff", to: "#c8d2d9", angle: 135 },
    ],
    layers: [
      { id: "bonds", shapes: [
        shape({ id: "bond-a", d: "M566 330L454 250", fill: "none", stroke: "#9aa7b1", strokeWidth: 16, component: "bonds" }),
        shape({ id: "bond-b", d: "M566 330L678 250", fill: "none", stroke: "#9aa7b1", strokeWidth: 16, component: "bonds" }),
      ] },
      { id: "atoms", shapes: [
        shape({ id: "oxygen", circle: [566, 350, 84] as [number, number, number], gradient: "oxygen", component: "oxygen" }),
        shape({ id: "hydrogen-a", circle: [446, 236, 52] as [number, number, number], gradient: "hydrogen", component: "hydrogen" }),
        shape({ id: "hydrogen-b", circle: [686, 236, 52] as [number, number, number], gradient: "hydrogen", component: "hydrogen" }),
        shape({ id: "angle-arc", d: "M518 300A72 72 0 0 1 614 300", fill: "none", stroke: "#c25a4a", strokeWidth: 3, component: "angle" }),
        // The lone pairs sit opposite the hydrogens, which is why the angle is
        // 104.5 and not 109.5: the shape is the argument.
        shape({ id: "lone-pair-a", d: "M520 430C536 452 548 464 552 484", fill: "none", stroke: "#7f9cc9", strokeWidth: 3, component: "oxygen" }),
        shape({ id: "lone-pair-b", d: "M612 430C596 452 584 464 580 484", fill: "none", stroke: "#7f9cc9", strokeWidth: 3, component: "oxygen" }),
        shape({ id: "dipole-arrow", d: "M566 470V520", fill: "none", stroke: "#c25a4a", strokeWidth: 3, component: "polarity" }),
        shape({ id: "dipole-head", d: "M566 536L556 516H576Z", fill: "#c25a4a", component: "polarity" }),
      ] },
    ],
    annotations: [
      { id: "angle", text: "104.5°", x: 566, y: 292, size: 18, anchor: "middle", weight: 600 },
      { id: "oxygen-symbol", text: "O", x: 566, y: 362, size: 30, anchor: "middle", weight: 700 },
      { id: "hydrogen-a-symbol", text: "H", x: 446, y: 246, size: 24, anchor: "middle", weight: 700 },
      { id: "hydrogen-b-symbol", text: "H", x: 686, y: 246, size: 24, anchor: "middle", weight: 700 },
    ],
    labels: [
      { id: "angle", text: "Bond angle", detail: "104.5 degrees; methane is 109.5, and that difference matters", at: [566, 300], component: "angle" },
      { id: "polar", text: "Why it matters", detail: "the oxygen pulls the electrons, so the molecule has a positive and a negative end", at: [566, 350], component: "oxygen" },
      { id: "dipole", text: "Dipole", detail: "the arrow points to the negative end: that is what makes water a solvent", at: [566, 520], component: "polarity" },
    ],
    caption: "structural model: the bond angle is measured; the atom radii are not to scale",
  };
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const ILLUSTRATION_BUILDERS: Record<string, () => IllustrationScene> = {
  "plant-cell": plantCell,
  "animal-cell": animalCell,
  "heart-anatomy": heartAnatomy,
  "leaf-cross-section": leafCrossSection,
  "water-cycle": () => waterCycle(false),
  "water-cycle-animated": () => waterCycle(true),
  "world-map": worldMap,
  "skin-layers": skinLayers,
  "earth-layers": earthLayers,
  "solids": solids,
  "solar-system": solarSystem,
  "geometry-construction": geometryConstruction,
  "molecule-water": moleculeWater,
};

export function illustrationById(id: string): IllustrationScene | undefined {
  const builder = ILLUSTRATION_BUILDERS[id];
  return builder ? builder() : undefined;
}

export function knownIllustrationIds(): string[] {
  return Object.keys(ILLUSTRATION_BUILDERS);
}

export function illustrationLayout(id: string) {
  const scene = illustrationById(id);
  return scene ? layoutIllustrationLabels(scene) : undefined;
}

export type { IllustrationLayer };
