// v5.6.1 (SPEC §21.4): texts that differ between the levels of one exercise. The base texts in exercise-texts.mjs hold
// for every level without an entry here; an entry replaces `short` / `setup` and single steps ({ index: text }) so that
// the shown text always fits the band, range, support and leg of the level. Written to `levels[i].text` in
// data/exercises.json by `node tools/exercise-texts.mjs`. Keys are levels as shown in the app („Stufe 1“ = 1).

/** The same override for several levels. */
const on = (levels, text) => Object.fromEntries(levels.map((l) => [l, text]));
const SWING_CHECK = 'Schwingplatte auf ebenem Boden, Federn und Rahmen prüfen (Tragkraft beachten).';
const SLING = 'Befestige den Schlingentrainer oben in der Tür (Scharnierseite), schließ die Tür zu dir hin und am besten ab. Teste den Halt mit einem kräftigen Zug.';
const PAD_WALL = 'Leg das Kissen auf rutschfesten Boden und stell dich seitlich neben eine Wand, ca. eine Unterarmlänge entfernt';

const slrLoop = {
  setup: 'Leg dich auf den Rücken auf die Matte, Loop um beide Fußgelenke. Das nicht trainierte Bein ist aufgestellt, das Trainingsbein liegt lang.',
  steps: { 0: 'Leg dich hin, Loop um die Fußgelenke, ein Bein aufgestellt.' },
};
const wallSit = (deg) => ({
  setup: `Stell dich mit dem Rücken an die Wand. Die Fersen stehen ca. 30–40 cm (gut zwei Fußlängen) vor der Wand, Füße hüftbreit. Gesäß, Rücken und Hinterkopf berühren die Wand. Tiefe: ca. ${deg}° – nicht tiefer.`,
  steps: { 1: `Rutsch an der Wand runter, bis die Knie ca. ${deg}° gebeugt sind.` },
});
const sitChair = 'Stell einen festen Stuhl ohne Rollen mit der Lehne an die Wand.';
const sitStaggered = {
  setup: `${sitChair} Setz dich vorn auf die Kante, Arme vor der Brust gekreuzt. Der linke Fuß steht eine halbe Fußlänge weiter hinten als der rechte.`,
  steps: { 0: 'Vorn auf den Stuhl, linker Fuß etwas weiter hinten.', 2: 'Steh auf – das linke Bein arbeitet dabei etwas mehr.' },
};
const squatWall = 'Stell dich mit dem Gesicht zur Wand, ca. eine Armlänge entfernt. Die Fingerspitzen berühren die Wand auf Bauchhöhe nur leicht. Füße hüftbreit';
const miniSquat = (deg) => ({
  short: 'Kleine Kniebeuge mit Loop – Beinachse stabil halten, Tiefe streng begrenzt.',
  setup: `${squatWall}, Loop knapp oberhalb der Knie. Tiefe: höchstens ${deg}°.`,
  steps: { 0: 'Gesicht zur Wand, eine Armlänge Abstand, Loop über den Knien.', 2: `Beug höchstens ${deg}°, Knie drücken leicht gegen den Loop.` },
});
const bridgeLie = 'Leg dich auf den Rücken auf die Matte. Füße hüftbreit und eher weit vom Gesäß weg (Knie ca. 60–70° gebeugt), Arme neben dem Körper.';
const bridgeLoop = {
  short: 'Becken heben, Knie gegen den Loop – kräftigt Gesäß und Beinrückseite, schont das Knie.',
  setup: `${bridgeLie} Loop knapp über den Knien.`,
  steps: { 0: 'Rückenlage, Loop über den Knien, Füße eher weit weg.', 1: 'Drück die Knie leicht nach außen gegen den Loop.' },
};
const clamLoop = {
  setup: 'Leg dich auf die Seite auf die Matte, Kopf auf dem unteren Arm. Hüfte ca. 45°, Knie ca. 90° gebeugt, Fersen zusammen. Loop knapp über den Knien.',
  steps: { 0: 'Seitlage, Knie gebeugt, Fersen zusammen, Loop über den Knien.' },
};
const abductionLoop = {
  setup: 'Leg dich auf die Seite auf die Matte, Kopf auf dem unteren Arm. Unteres Bein leicht gebeugt, oberes Bein gestreckt in Verlängerung des Körpers. Loop knapp über den Knien.',
  steps: { 0: 'Seitlage, Loop über den Knien, oberes Bein lang.' },
};
const calfOneLeg = {
  setup: 'Stell dich mit dem Gesicht zur Wand, ca. 30 cm (eine Fußlänge) entfernt. Leg die Hände auf Brusthöhe leicht an die Wand. Stell dich aufs linke Bein, der rechte Fuß ist vom Boden gelöst. Rechts zum Ausgleich danach gleich viele.',
  steps: { 0: 'Gesicht zur Wand, Hände an die Wand, aufs linke Bein stellen.', 1: 'Drück dich links langsam auf die Zehenspitzen hoch.' },
};
const stanceWall = 'Stell dich seitlich neben eine Wand, ca. eine Unterarmlänge entfernt, sodass deine Hand sie jederzeit erreicht.';
const bottle = (size) => ({
  setup: `Leg dich auf die linke Seite (für den rechten Arm), Kopf gestützt, Kissen zwischen den Knien. Oberer Ellbogen 90° gebeugt am Körper, Handtuchrolle darunter, in der oberen Hand eine ${size}-l-Flasche.`,
  steps: { 1: `Dreh den Unterarm mit der ${size}-l-Flasche langsam nach oben.` },
});
const plankTable = {
  short: 'Seitstütz an der Tischkante – seitliche Rumpfkraft ganz ohne Knien.',
  setup: 'Stell dich seitlich neben einen stabilen Tisch, der an der Wand steht. Leg den Unterarm auf die Tischkante, Ellbogen unter der Schulter. Die Füße stehen ca. zwei Schritte vom Tisch weg, Beine gestreckt. Nie auf einem Stuhl mit Rollen.',
  steps: { 0: 'Seitlich zum Tisch, Unterarm auf die Kante, Füße weiter weg.' },
};
const slingRow = (dist) => ({
  setup: `${SLING} Stell dich mit dem Gesicht zur Tür, Füße hüftbreit ${dist}. Griffe fassen, die Hände bleiben unter Schulterhöhe.`,
});
const slingSquat = (deg) => ({ steps: { 2: `Höchstens ${deg}° beugen, kurz halten.` } });
const swingSquatSetup = (hands, deg) => `${SWING_CHECK} Barfuß mittig auf die Platte, Füße hüftbreit, ${hands}. Tiefe: höchstens ${deg}° – nie tiefer.`;
const swingSplit = (hand) => `${SWING_CHECK} Stell dich an die Seite der Platte, wo der Rahmen Platz lässt. Linken Fuß barfuß mittig auf die Platte, rechter Fuß bleibt einen kleinen Schritt dahinter auf dem Boden. ${hand}`;
const padSquat = 'Leg das Kissen eine Armlänge vor die Wand und stell dich mit dem Gesicht zur Wand barfuß darauf.';
const padStep = 'Stell dich seitlich neben eine Wand, ca. eine Unterarmlänge entfernt';

export const LEVEL_TEXTS = {
  'straight-leg-raise': on([4, 5], slrLoop),
  'wall-sit': { ...on([1, 2], wallSit(30)), ...on([3, 4], wallSit(45)) },
  'sit-to-stand': {
    ...on([1, 2], {
      setup: `${sitChair} Leg ein Kissen auf die Sitzfläche (höherer Sitz). Setz dich vorn auf die Kante, Füße hüftbreit, Arme vor der Brust gekreuzt.`,
      steps: { 0: 'Setz dich vorn aufs Kissen, Arme vor der Brust.' },
    }),
    3: { setup: `${sitChair} Diesmal ohne Kissen. Setz dich vorn auf die Kante, Füße hüftbreit, Arme vor der Brust gekreuzt.` },
    ...on([4, 5], sitStaggered),
  },
  'mini-squat': {
    1: { setup: `${squatWall}. Tiefe: höchstens 30°.`, steps: { 2: 'Beug höchstens 30°, die Knie bleiben über den Füßen.' } },
    2: miniSquat(45), 3: miniSquat(60), 4: miniSquat(60),
  },
  'glute-bridge': {
    ...on([2, 3], bridgeLoop),
    4: { ...bridgeLoop,
      short: 'Becken oben halten und mit Loop abwechselnd die Füße anheben – Gesäß und Rumpf arbeiten zusammen.',
      steps: { ...bridgeLoop.steps, 2: 'Becken heben, dann abwechselnd einen Fuß kurz anheben.', 3: 'Das Becken bleibt oben und waagerecht. Danach langsam ablegen.' } },
    5: {
      short: 'Becken mit dem linken Bein heben – kräftigt Gesäß und Beinrückseite gezielt links.',
      setup: 'Leg dich auf den Rücken auf die Matte, Arme neben dem Körper. Linker Fuß aufgestellt und eher weit vom Gesäß weg (Knie ca. 60–70° gebeugt), das rechte Bein ist gestreckt in der Luft.',
      steps: { 0: 'Rückenlage, linker Fuß aufgestellt, rechtes Bein gestreckt.', 1: 'Drück die linke Ferse in den Boden, das Knie bleibt gerade.', 2: 'Gesäß anspannen, Becken heben – es bleibt waagerecht.' },
    },
  },
  clamshell: on([2, 3, 4], clamLoop),
  'side-lying-hip-abduction': on([3, 4], abductionLoop),
  'standing-hip-abduction': {
    4: {
      setup: 'Stell dich seitlich zur Tür, die linke Schulter zeigt zur Tür, gut einen Schritt entfernt. Steh frei, die Hand bleibt nah am Türrahmen oder an der Wand. Schlaufe ums rechte Fußgelenk, links ist Standbein mit weichem Knie. Für die andere Seite umdrehen.',
      steps: { 1: 'Linke Seite zur Tür, frei stehen, die Hand bleibt in Reichweite.' },
    },
  },
  'hamstring-bridge-chair': {
    4: {
      short: 'Linke Ferse auf dem Stuhl, Becken heben – Beinbeuger und Gesäß links, bei fast gestrecktem Knie.',
      setup: 'Stell einen festen Stuhl ohne Rollen vor die Matte (Lehne an der Wand). Leg dich auf den Rücken, die linke Ferse auf die Sitzfläche, Knie nur leicht gebeugt (ca. 20–30°). Das rechte Bein ist gestreckt in der Luft, Arme neben dem Körper.',
      steps: { 0: 'Rückenlage, linke Ferse auf den festen Stuhl.', 1: 'Rechtes Bein in die Luft, linke Ferse in die Sitzfläche drücken.', 2: 'Becken heben, bis Schultern, Hüfte und Ferse eine Linie bilden.' },
    },
  },
  'hamstring-bridge-step': {
    3: { setup: 'Leg dich auf den Rücken vor die Stufe auf die Matte. Beide Fersen auf die Stufe, Knie nur leicht gebeugt (ca. 20–30°). Arme neben dem Körper.', steps: { 1: 'Knie leicht gebeugt, die linke Ferse drückt stärker als die rechte.' } },
    4: {
      short: 'Linke Ferse auf der Stufe, Becken heben – Beinbeuger und Gesäß links, bei fast gestrecktem Knie.',
      setup: 'Leg dich auf den Rücken vor die Stufe auf die Matte. Die linke Ferse steht auf der Stufe, Knie nur leicht gebeugt (ca. 20–30°). Das rechte Bein ist gestreckt in der Luft, Arme neben dem Körper.',
      steps: { 0: 'Rückenlage, linke Ferse auf die Stufe.', 1: 'Rechtes Bein in die Luft, linke Ferse in die Stufe drücken.' },
    },
  },
  'calf-raise': on([3, 4, 5], calfOneLeg),
  'single-leg-stance': {
    2: { setup: `${stanceWall} Die Augen schließt du erst, wenn du ruhig stehst.`, steps: { 2: 'Rechten Fuß lösen, ruhig werden, dann die Augen schließen.', 3: 'Halten. Bei Wackeln: Augen auf und an die Wand fassen.' } },
    3: { setup: `${stanceWall} Leg ein Kissen oder die gefaltete Matte unter den linken Fuß.`, steps: { 1: 'Linker Fuß mittig aufs Kissen, Knie leicht gebeugt.' } },
    4: { setup: `${stanceWall} Stell dir einen halben Stern vor dem rechten Fuß vor.`, steps: { 2: 'Rechter Fuß tippt nach vorn, zur Seite und nach hinten.', 3: 'Links ruhig stehen bleiben, ohne das Knie zu drehen.' } },
    5: { setup: `${stanceWall} Halte das Band vor dem Bauch in beiden Händen.`, steps: { 0: 'Seitlich neben die Wand, Band vor dem Bauch.', 3: 'Band ruhig auseinanderziehen und lösen, das Knie bleibt still.' } },
  },
  'prone-ytw': {
    4: { setup: 'Leg dich auf den Bauch auf die Matte, Kissen unter dem Becken, Stirn auf einem kleinen Handtuch. In jeder Hand eine 0,5-l-Flasche. Drückt die Bauchlage aufs linke Knie: gefaltetes Handtuch darunter.', steps: { 0: 'Bauchlage, Stirn aufs Handtuch, in jeder Hand eine Flasche.' } },
  },
  'wall-slide': { 4: { steps: { 2: 'Lass die Unterarme hochgleiten und löse sie oben kurz.' } } },
  'sidelying-er': { 2: bottle('0,5'), ...on([3, 4], bottle('1')) },
  'dead-bug': {
    1: {
      short: 'In Rückenlage die Arme gegen das Band halten – Rumpfkontrolle ohne Kniebelastung.',
      steps: { 2: 'Beide Füße bleiben am Boden. Ausatmen, Bauch anspannen.', 3: 'Einatmen, etwas lockern – die Arme bleiben oben.' },
    },
    4: {
      short: 'In Rückenlage die Arme gegen das Band halten und ein Bein aus der Tischposition senken.',
      setup: 'Leg dich auf den Rücken auf die Matte, Kopf zur Tür, ca. 1 m vor der Tür. Bandenden greifen, Arme gestreckt Richtung Decke. Beide Beine in die Tischposition: Hüfte und Knie 90°, Unterschenkel waagerecht. Mit Schulterschutz ersetzt die App diese Übung.',
      steps: { 1: 'Arme zur Decke, Beine in Tischposition, Rücken flach.', 2: 'Ein Bein langsam senken, bis die Ferse fast den Boden berührt.' },
    },
  },
  'side-plank-elevated': on([3, 4], plankTable),
  'chair-dip': {
    3: { steps: { 1: 'Gesäß vor den Stuhl schieben, die Beine helfen nur wenig.' } },
    4: { steps: { 1: 'Gesäß vor den Stuhl schieben, linkes Bein nur leicht aufsetzen.' } },
  },
  'seated-press-up': {
    ...on([1, 2], { steps: { 2: 'Arme strecken, die Beine helfen mit – Gesäß hebt ab, halten.' } }),
    3: { steps: { 2: 'Arme strecken, links nur leicht aufsetzen – oben halten.' } },
    4: { steps: { 2: 'Arme strecken, nur der rechte Fuß bleibt am Boden – halten.' } },
  },
  'right-leg-sit-to-stand': {
    1: { setup: 'Setz dich auf einen festen Stuhl ohne Rollen (Lehne an der Wand), ein Kissen auf der Sitzfläche macht ihn höher. Rechter Fuß unter dem Knie, linker Fuß eine halbe Fußlänge weiter vorn. Arme vor der Brust gekreuzt.' },
    4: { steps: { 2: 'Über das rechte Bein aufstehen, links berühren nur die Zehen.' } },
  },
  'single-leg-stance-reach': {
    1: { steps: { 0: 'Seitlich an die Wand, die nahe Hand mit Fingerkontakt.' } },
    ...on([2, 3], { steps: { 0: 'Seitlich an die Wand, freihändig aufs linke Bein stellen.' } }),
    4: { setup: 'Stell dich seitlich neben eine Wand, ca. eine Unterarmlänge entfernt, die Hand in Reichweite. Stell dich mit dem linken Bein auf ein Kissen, Knie ganz leicht gebeugt. Mit Schulterschutz nimmt die App den einfachen Einbeinstand.', steps: { 0: 'Seitlich an die Wand, mit dem linken Bein aufs Kissen.' } },
  },
  'sling-row': {
    ...on([1, 2], slingRow('ca. zwei Schritte vor der Tür – du stehst fast aufrecht')),
    3: slingRow('ca. anderthalb Schritte vor der Tür, also etwas näher'),
    4: slingRow('dicht an der Tür, fast unter dem Anker – du hängst flacher'),
  },
  'sling-plank-forearms': on([3, 4], {
    setup: `${SLING} Schlaufen auf Hüfthöhe einstellen. Stell dich mit dem Rücken zur Tür, die Füße hüftbreit ca. eine Fußlänge davor – so liegst du flacher.`,
  }),
  'sling-assisted-mini-squat': { ...on([1, 2], slingSquat(45)), ...on([3, 4], slingSquat(60)) },
  'box-squat-bed-edge': {
    ...on([3, 4], { setup: 'Stell dich mit dem Rücken vor eine feste Bett- oder Sofakante, die Kante berührt fast die Waden. Füße hüftbreit, Arme vor der Brust gekreuzt. Diesmal ohne Kissen.' }),
  },
  'swing-stand-both': {
    1: { steps: { 2: 'Beide Hände halten den Rahmen, die Platte so ruhig wie möglich.' } },
    2: { steps: { 2: 'Eine Hand lösen, die andere hält den Rahmen. Platte ruhig.' } },
    3: { steps: { 2: 'Beide Hände lösen, dicht über dem Rahmen. Platte ruhig halten.' } },
    4: { steps: { 1: 'Füße hüftbreit, Knie weich, Hände dicht über dem Rahmen.', 2: 'Kopf langsam nach links und rechts drehen, Platte ruhig halten.' } },
    5: { steps: { 1: 'Füße hüftbreit, Knie weich, Hände dicht über dem Rahmen.', 2: 'Augen kurz schließen. Bei Wackeln: Augen auf und festhalten.' } },
  },
  'swing-single-leg-stance': {
    3: { steps: { 1: 'Aufs linke Bein, rechten Fuß lösen, eine Hand am Rahmen.' } },
    4: { steps: { 1: 'Aufs linke Bein, rechten Fuß lösen, beide Hände lösen.' } },
    ...on([5, 6], { steps: { 1: 'Aufs linke Bein, rechten Fuß lösen, beide Hände lösen.', 2: 'Platte ruhig halten, dabei den Kopf langsam drehen.' } }),
  },
  'swing-mini-squat': {
    ...on([1, 2], { setup: swingSquatSetup('beide Hände an den Griffen des Rahmens', 30), steps: { 1: 'Gesäß leicht nach hinten, Knie höchstens 30° beugen.' } }),
    3: { setup: swingSquatSetup('eine Hand am Griff des Rahmens', 30), steps: { 0: 'Mittig auf die Platte, Füße hüftbreit, eine Hand am Rahmen.', 1: 'Gesäß leicht nach hinten, Knie höchstens 30° beugen.' } },
    4: { setup: swingSquatSetup('die Hände dicht über dem Rahmen', 45), steps: { 0: 'Mittig auf die Platte, Füße hüftbreit, Hände dicht am Rahmen.', 1: 'Gesäß leicht nach hinten, Knie höchstens 45° beugen.' } },
  },
  'swing-split-stance': {
    2: { setup: swingSplit('Beide Hände sind frei, der Rahmen bleibt in Reichweite.'), steps: { 1: 'Freihändig stehen, der Rahmen bleibt in Reichweite.' } },
    3: { steps: { 2: 'Gewicht langsam vor und zurück verlagern, Platte führen.' } },
    4: { steps: { 2: 'Gewicht vor und zurück verlagern, dabei den Kopf drehen.' } },
  },
  'swing-single-leg-perturbation': {
    1: {
      short: 'Einbeinstand auf der Schwingplatte, die Arme bewegen sich tief hin und her – Kniekontrolle unter Störung.',
      setup: `${SWING_CHECK} Barfuß mittig auf die Platte, die Hände vor dem Bauch. Die Arme bleiben tief (unter Brusthöhe, schulterfreundlich). Wird es zu wacklig: an den Rahmen greifen.`,
      steps: { 0: 'Mittig auf die Platte, Hände vor dem Bauch.', 2: 'Arme tief hin und her führen, die Platte bleibt ruhig.' },
    },
    4: { steps: { 2: 'Band auseinanderziehen, dabei den Kopf langsam drehen.' } },
  },
  'pad-stand-both': {
    2: { steps: { 1: 'Mit beiden Füßen mittig aufs Kissen, freihändig stehen.', 2: 'Knie weich, den Kopf langsam nach links und rechts drehen.' } },
    3: { steps: { 1: 'Füße eng zusammen mittig aufs Kissen, Hand nah an der Wand.' } },
    4: { steps: { 2: 'Knie weich, ruhig werden, dann die Augen schließen.' } },
  },
  'pad-single-leg-stance': {
    1: { setup: `${PAD_WALL}, die Hand an der Wand. Barfuß oder in Socken.`, steps: { 0: 'Seitlich an die Wand, barfuß aufs Kissen, Hand an der Wand.' } },
    2: { setup: `${PAD_WALL}, nur die Fingerspitzen an der Wand. Barfuß oder in Socken.`, steps: { 0: 'Barfuß aufs Kissen, nur die Fingerspitzen an der Wand.' } },
    3: { setup: `${PAD_WALL}. Steh freihändig, die Hand bleibt nah an der Wand. Barfuß oder in Socken.`, steps: { 0: 'Barfuß aufs Kissen, freihändig, Hand nah an der Wand.' } },
    4: { setup: `${PAD_WALL}. Steh freihändig, die Hand bleibt nah an der Wand. Barfuß oder in Socken.`, steps: { 0: 'Barfuß aufs Kissen, freihändig, Hand nah an der Wand.', 2: 'Becken waagerecht halten, den Kopf langsam drehen.' } },
    5: { setup: `${PAD_WALL}. Die Hand bleibt nah an der Wand. Barfuß oder in Socken.`, steps: { 0: 'Barfuß aufs Kissen, die Hand nah an der Wand.', 2: 'Ruhig werden, dann die Augen kurz schließen.' } },
  },
  'pad-mini-squat': {
    ...on([1, 2], { setup: `${padSquat} Fingerspitzen leicht auf Bauchhöhe an der Wand. Füße hüftbreit. Tiefe: höchstens 30° – nie tiefer.`, steps: { 1: 'Gesäß nach hinten, Knie höchstens 30° beugen.' } }),
    ...on([3, 4], { setup: `${padSquat} Steh freihändig, die Hände bleiben nah an der Wand. Füße hüftbreit. Tiefe: höchstens 45° – nie tiefer.`, steps: { 0: 'Gesicht zur Wand, barfuß aufs Kissen, Hände nah an der Wand.', 1: 'Gesäß nach hinten, Knie höchstens 45° beugen.' } }),
  },
  'pad-step-on': {
    1: { setup: `${padStep}, die nahe Hand an der Wand. Leg das Kissen einen kleinen Schritt (ca. 30 cm) vor deine Füße. Barfuß oder in Socken.`, steps: { 0: 'Hand an die Wand, Kissen einen kleinen Schritt vor dir.' } },
    2: { steps: { 0: 'Freihändig, Wand in Reichweite, Kissen einen Schritt vor dir.' } },
    3: { steps: { 0: 'Freihändig, Wand in Reichweite, Kissen einen Schritt vor dir.', 2: '3 s ruhig stehen, dann zurück auf den Boden.' } },
    4: {
      short: 'Seitlich aufs Kissen treten, stabilisieren, zurück – übt das sichere Auffangen.',
      setup: `${padStep}, die Hand in Reichweite. Leg das Kissen einen kleinen Schritt (ca. 30 cm) links neben deine Füße, für das rechte Bein auf die andere Seite. Barfuß oder in Socken.`,
      steps: { 0: 'Neben die Wand, das Kissen einen kleinen Schritt neben dir.', 1: 'Mit dem linken Fuß seitlich aufs Kissen, Knie leicht gebeugt.', 3: 'Danach umdrehen und mit dem rechten Bein.' },
    },
  },
  'pad-single-leg-perturbation': {
    1: {
      short: 'Einbeinstand auf dem Kissen, die Arme bewegen sich tief hin und her – Kniekontrolle unter Störung.',
      setup: `${PAD_WALL}. Die Hände sind vor dem Bauch, die Arme bleiben tief (unter Brusthöhe). Wird es zu wacklig: an die Wand fassen.`,
      steps: { 0: 'Seitlich an die Wand, barfuß aufs Kissen, Hände vor dem Bauch.', 2: 'Arme tief und gleichmäßig hin und her führen.' },
    },
    4: { steps: { 2: 'Band auseinanderziehen, dabei den Kopf langsam drehen.' } },
  },
};
