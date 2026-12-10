// Beeswarm of Austin shelter dog stays, drawn with D3.
// The dots are painted on a <canvas> (thousands of SVG circles are too slow
// to animate); the axis labels, column labels and medians are SVG on top.
// y = days in the shelter (never changes)
// x = a column per group; scrolling swaps which grouping is used

const DATA_URL = "data/dogs.json";
const MS_PER_DAY = 1000 * 60 * 60 * 24;

// ---------- The two ways of grouping dogs ----------

// The shelter's color field is free text ("Brown Brindle", "Buff", ...),
// so the colors are bucketed into a few groups here.
const COAT_GROUPS = [
  { key: "black", label: "Black", fill: "#2b2623", names: ["black", "black brown"] },
  { key: "white", label: "White", fill: "#ffffff", edge: "#8f8577", names: ["white", "albino"] },
  { key: "brown", label: "Brown", fill: "#7a4a2b", names: ["brown", "chocolate", "liver", "bronze"] },
  {
    key: "tan",
    label: "Tan & cream",
    short: "Tan",
    fill: "#dcb783",
    names: ["tan", "cream", "buff", "fawn", "gold", "blonde", "apricot", "yellow", "yellow gold", "wheaten", "silver fawn"],
  },
  { key: "red", label: "Red", fill: "#b5532a", names: ["red", "red brown", "rust", "chestnut", "cinnamon"] },
  { key: "grey", label: "Grey & blue", short: "Grey", fill: "#7f8d9b", names: ["grey", "blue", "silver", "charcoal", "ghost grey"] },
  { key: "brindle", label: "Brindle", fill: "#a8862a", names: [] },
  { key: "other", label: "Patterned & other", short: "Other", fill: "#3f8f86", names: [] },
];

// Matches --panel in style.css: the chart's background color
const PANEL_COLOR = "#fbf8f1";

const AGE_GROUPS = [
  { key: "a0", label: "Under 6 mo", maxYears: 0.5 },
  { key: "a1", label: "6–12 mo", maxYears: 1 },
  { key: "a2", label: "1–2 yr", maxYears: 2 },
  { key: "a3", label: "2–5 yr", maxYears: 5 },
  { key: "a4", label: "5–8 yr", maxYears: 8 },
  { key: "a5", label: "8+ yr", maxYears: Infinity },
];

// Breed is also free text (108 different names in this data), and shelter
// breed labels are often a best guess from looks. These are broad buckets.
const BREED_GROUPS = [
  { key: "pit", label: "Pit bull type", short: "Pit bull" },
  { key: "retriever", label: "Labs & retrievers", short: "Labs" },
  { key: "shepherd", label: "Shepherds" },
  { key: "small", label: "Small breeds" },
  { key: "guardian", label: "Guardians & mastiffs", short: "Guardians" },
  { key: "herding", label: "Herding" },
  { key: "hound", label: "Hounds & pointers", short: "Hounds" },
  { key: "northern", label: "Huskies & spitz", short: "Huskies" },
  { key: "other", label: "Mixed & other", short: "Mixed" },
];

// The opening view: every dog in one shared column, before any sorting
const ALL_GROUPS = [{ key: "all", label: "All adopted dogs", short: "All dogs", compareName: "overall" }];

const VIEWS = {
  all: { key: "all", title: "Days in the shelter, all adopted dogs", field: "allGroup", groups: ALL_GROUPS, columnShare: 0.45 },
  color: { key: "color", title: "Days in the shelter, by coat color", field: "coatGroup", groups: COAT_GROUPS },
  age: { key: "age", title: "Days in the shelter, by age at arrival", field: "ageGroup", groups: AGE_GROUPS },
  breed: { key: "breed", title: "Days in the shelter, by breed group", field: "breedGroup", groups: BREED_GROUPS },
};

function coatGroupOf(colorName) {
  const name = colorName.toLowerCase();
  if (name.includes("brindle")) return "brindle";
  const match = COAT_GROUPS.find((group) => group.names.includes(name));
  return match ? match.key : "other"; // tri color, merle, sable, unknown...
}

// The order of these checks matters: "French Bulldog" has to be caught as a
// small breed before "bulldog" is checked, and so on.
function breedGroupOf(breedName) {
  const name = breedName.toLowerCase();
  const hasAny = (words) => words.some((word) => name.includes(word));

  if (hasAny(["pit bull", "staffordshire", "bull terrier"])) return "pit";
  if (hasAny(["retriever", "labradoodle"])) return "retriever";
  if (hasAny(["cattle dog", "collie", "australian shepherd", "kelpie", "corgi", "sheep dog", "blue lacy"])) return "herding";
  if (
    hasAny([
      "pyrenees", "anatolian", "kangal", "rottweiler", "boxer", "american bulldog", "english bulldog", "mastiff",
      "doberman", "great dane", "cane corso", "boerboel", "saint bernard", "dogo", "shar pei",
    ])
  ) {
    return "guardian";
  }
  if (hasAny(["shepherd", "malinois", "beauceron"])) return "shepherd";
  if (hasAny(["husky", "akita", "spitz", "shiba", "chow"])) return "northern";
  if (
    hasAny([
      "chihuahua", "terrier", "shih tzu", "dachshund", "poodle - miniature", "poodle - toy", "schnauzer - miniature",
      "pug", "french bulldog", "cavalier", "pinscher", "havanese", "pekingese", "schipperke",
    ])
  ) {
    return "small";
  }
  if (hasAny(["hound", "pointer", "mouth cur", "mountain cur", "catahoula", "beagle", "vizsla", "ridgeback", "setter", "weimaraner", "griffon"])) {
    return "hound";
  }
  return "other"; // mixed breed, standard poodle, dalmatian, unknown...
}

function ageGroupOf(years) {
  return AGE_GROUPS.find((group) => years < group.maxYears).key;
}

// ---------- Page state ----------

let dogs = [];
let currentView = "all";
let size = { width: 0, height: 0 };
let yScale;
let currentRadius = 3; // how big each dot is drawn
let dotSpacing = 7; // distance between the centers of two neighboring dots
let dotGap = 1; // the empty ring left around every dot
let visibleTicks = [];
let hoveredDog = null; // the dot under the mouse (shows the tooltip)
let selectedDog = null; // the dot that was clicked or tapped (shows in the photo card)
let slideTimer = null;
let medianOpacity = 1; // the median lines fade in while the dots slide
let fadedMedian = null; // the group whose median line is see-through right now
let pitsHidden = false; // the coat color step's button hides the pit bulls on that chart
let pitAlpha = 1; // how visible the pit bull dots are (0 = hidden); fades when toggled
let pitTimer = null;

// Timing, in milliseconds
const SLIDE_MS = 1100; // how long one dot takes to slide to its new column
const STAGGER_MS = 400; // the last dot starts this much later than the first


const svg = d3.select("#swarm");
const gridLayer = svg.append("g");
const columnLayer = svg.append("g");
const medianLayer = svg.append("g");
const canvas = document.querySelector("#dots");
const context = canvas.getContext("2d");
const tooltip = document.querySelector("#tooltip");
const chartBox = document.querySelector("#chart");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- Load and prepare the data ----------

async function loadDogs() {
  const response = await fetch(DATA_URL);
  if (!response.ok) throw new Error("Could not load " + DATA_URL);
  const file = await response.json();

  // The file stores each dog as a short array to save space. Turn every one
  // back into an object like { id: "13060", name: null, type: "Dog", ... }
  const records = file.dogs.map(function (row) {
    const record = {};
    file.columns.forEach((column, index) => (record[column] = row[index]));
    return record;
  });

  return records.map(function (record, index) {
    const intake = new Date(record.intakeDate);
    const outcome = new Date(record.outcomeDate);
    const ageYears = (intake - new Date(record.birthDate)) / MS_PER_DAY / 365.25;
    return {
      ...record,
      days: (outcome - intake) / MS_PER_DAY,
      ageYears: ageYears,
      coatGroup: coatGroupOf(record.color),
      ageGroup: ageGroupOf(ageYears),
      breedGroup: breedGroupOf(record.breed),
      allGroup: "all",
      order: index,
      x: {}, // one x position per view, filled in by layoutView()
      y: 0,
      drawX: 0, // where the dot is painted right now (changes during a slide)
      slideFrom: 0,
      slideDelay: (index % 40) * 10, // milliseconds, so dots don't all leave at once
    };
  });
}

// ---------- Layout ----------

// Column labels are tilted 45 degrees (the small columns are too narrow for
// flat labels). The margins are sized from the real label text, so they grow
// when the text is bigger: on desktop, or when someone raises their browser's
// font size (WCAG 1.4.4, Resize Text).
const LABEL_ANGLE = 45;
const LABEL_OFFSET = 12; // gap between the bottom of the plot and the labels
let labelRoom = { left: 80, bottom: 110, lineHeight: 18 };

function getMargins() {
  return { top: 8, right: 8, bottom: labelRoom.bottom, left: labelRoom.left };
}

// On phone-width screens the long group names are swapped for short ones
function columnLabel(group) {
  return size.width < 600 && group.short ? group.short : group.label;
}

// Draws every label invisibly, exactly as the chart draws it (same class, same
// tilt), measures how far it reaches, then removes it. Measuring the real
// rotated text means the margins fit whatever font and size the browser uses.
function measureLabels() {
  const probe = svg.append("g").attr("opacity", 0);
  const svgBox = svg.node().getBoundingClientRect();

  const tickWidths = DAY_TICKS.map(function (tick) {
    return probe.append("text").attr("class", "axis-label").text(tick.label).node().getBBox().width;
  });

  // Each tilted label hangs down and to the left of its column's center
  const reach = {};
  let deepest = 0;
  let lineHeight = 0;
  Object.values(VIEWS).forEach(function (view) {
    view.groups.forEach(function (group) {
      const text = probe
        .append("text")
        .attr("class", "column-label")
        .attr("text-anchor", "end")
        .attr("dy", "0.7em")
        .attr("transform", `rotate(-${LABEL_ANGLE})`)
        .text(columnLabel(group))
        .node();
      const box = text.getBoundingClientRect();
      reach[view.key + "/" + group.key] = svgBox.left - box.left; // how far left of the center it goes
      deepest = Math.max(deepest, box.bottom - svgBox.top); // how far below the baseline it goes
      lineHeight = Math.max(lineHeight, text.getBBox().height);
    });
  });
  probe.remove();

  labelRoom = {
    left: Math.ceil(d3.max(tickWidths) + 14),
    bottom: Math.ceil(LABEL_OFFSET + deepest + 6),
    lineHeight: lineHeight,
    reach: reach,
  };
}

// If the first column's label would hang past the left edge of the chart,
// widen the left margin until it fits
function makeRoomForFirstLabels() {
  let extra = 0;
  Object.values(VIEWS).forEach(function (view) {
    const first = view.groups[0];
    const overhang = labelRoom.reach[view.key + "/" + first.key] + 4 - first.center;
    extra = Math.max(extra, overhang);
  });
  if (extra <= 0) return false;
  labelRoom.left += Math.ceil(extra);
  return true;
}

// Busier columns get more width, so dots in crowded columns have room to spread
// out. Width grows with (number of dogs)^0.75, and no column gets so narrow
// that its label would collide with the next one.
function placeColumns(view) {
  const margin = getMargins();
  const plotWidth = size.width - margin.left - margin.right;
  // A tilted label needs about 1.5 lines of width so it doesn't run into its neighbor
  const minWidth = Math.max(plotWidth * 0.045, labelRoom.lineHeight * 1.5);

  view.groups.forEach((group) => (group.count = dogs.filter((dog) => dog[view.field] === group.key).length));
  const weights = view.groups.map((group) => Math.pow(group.count, 0.75));
  let widths = weights.map((weight) => Math.max(minWidth, (weight / d3.sum(weights)) * plotWidth));
  const total = d3.sum(widths);
  widths = widths.map((width) => (width / total) * plotWidth);

  // A view with one column (all dogs) gets a single centered swarm instead of
  // the whole width, so it still reads as a column
  if (view.columnShare) {
    widths = [plotWidth * view.columnShare];
  }

  let left = view.columnShare ? margin.left + (plotWidth - widths[0]) / 2 : margin.left;
  view.groups.forEach(function (group, index) {
    group.band = widths[index];
    group.center = left + widths[index] / 2;
    group.halfWidth = widths[index] / 2 - 5; // dots stay inside this
    group.lineHalfWidth = widths[index] / 2 - 1; // the median line pokes out past the dots
    left += widths[index];
  });
}

// Picks the dot spacing from how crowded the busiest spots are. For every dog
// we count the dogs in its column within 6px above or below it. The spacing is
// set so that 99% of dogs have room for a dot of their own; the busiest 1% overlap.
function chooseDotSize() {
  const window = 12;
  const densities = [];

  Object.values(VIEWS).forEach(function (view) {
    view.groups.forEach(function (group) {
      const ys = dogs.filter((dog) => dog[view.field] === group.key).map((dog) => dog.y).sort((a, b) => a - b);
      const area = 2 * group.halfWidth * window;
      let low = 0;
      let high = 0;
      ys.forEach(function (y) {
        while (y - ys[low] > window / 2) low++;
        while (high < ys.length && ys[high] - y <= window / 2) high++;
        densities.push((high - low) / area);
      });
    });
  });

  const busy = d3.quantile(densities, 0.99);
  // Dots packed in a honeycomb need 0.866 x spacing² of space each; the greedy
  // beeswarm packs a little looser than that, hence the 0.92
  dotSpacing = Math.min(8, Math.sqrt(1 / (0.866 * busy)) * 0.92);
  dotGap = Math.min(1.6, Math.max(0.8, dotSpacing * 0.25));
  currentRadius = Math.max(0.6, (dotSpacing - dotGap) / 2);
}

// Places every dog in its column for one view. Each dot keeps its exact y and
// is nudged sideways until it stops touching dots that are already placed.
function layoutView(view) {
  const gap = dotSpacing;
  const step = dotSpacing * 0.25;

  view.groups.forEach(function (group) {
    const center = group.center;
    const halfWidth = group.halfWidth;
    const members = dogs.filter((dog) => dog[view.field] === group.key).sort((a, b) => a.y - b.y);
    const placed = [];

    members.forEach(function (dog, memberIndex) {
      const firstSide = memberIndex % 2 === 0 ? 1 : -1;
      let offset = null;

      for (let k = 0; k * step <= halfWidth && offset === null; k++) {
        for (const side of [firstSide, -firstSide]) {
          const tryOffset = side * k * step;
          if (!touches(placed, tryOffset, dog.y, gap)) {
            offset = tryOffset;
            break;
          }
        }
      }

      // Column is full at this height: let the dot overlap inside its column
      if (offset === null) {
        offset = (((dog.order * 37) % 100) / 50 - 1) * halfWidth;
      }

      placed.push({ x: offset, y: dog.y });
      dog.x[view.key] = center + offset;
    });

    setGroupMedians(view, group, members);
  });
}

// Every column keeps two medians: with all its dogs, and without the pit
// bulls (used while the coat color step's button hides them).
function setGroupMedians(view, group, members) {
  group.medianAll = d3.median(members, (dog) => dog.days);
  group.medianNoPit = d3.median(members.filter((dog) => dog.breedGroup !== "pit"), (dog) => dog.days);
  group.median = pitsHidden && view.key === "color" ? group.medianNoPit : group.medianAll;
}

function touches(placed, x, y, gap) {
  // "placed" is sorted by y, so only the most recent dots can be close enough
  for (let i = placed.length - 1; i >= 0; i--) {
    const dy = y - placed[i].y;
    if (dy >= gap) break;
    const dx = x - placed[i].x;
    if (dx * dx + dy * dy < gap * gap) return true;
  }
  return false;
}

// ---------- Drawing ----------

const Y_CAP_DAYS = 730; // top of the y axis: 2 years

const DAY_TICKS = [
  { days: 0, label: "Same day" },
  { days: 1, label: "1 day" },
  { days: 3, label: "3 days" },
  { days: 7, label: "1 week" },
  { days: 14, label: "2 weeks" },
  { days: 30, label: "1 month" },
  { days: 90, label: "3 months" },
  { days: 180, label: "6 months" },
  { days: 365, label: "1 year" },
  { days: 730, label: "2+ years" },
];

// Measures the chart box, rebuilds the scale and all layouts, then draws
function resizeChart() {
  size = { width: chartBox.clientWidth, height: chartBox.clientHeight };
  if (size.width === 0 || size.height === 0) return;

  // Match the SVG's coordinates to its new size BEFORE measuring labels.
  // (Measuring first, while the old viewBox still scaled everything, made the
  // margins too small after a window resize, which cut labels off.)
  svg.attr("viewBox", `0 0 ${size.width} ${size.height}`);
  measureLabels();
  const margin = getMargins();

  // Size the canvas for sharp dots on high-resolution screens
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = size.width * pixelRatio;
  canvas.height = size.height * pixelRatio;
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

  // Log scale on (days + 1) so same-day stays still have a place to sit
  // The axis stops at 2 years. Only 4 of the 1,400 dogs stayed longer, and
  // stretching the axis for them left a mostly empty band under the legend.
  // Those few dogs sit on the top "2+ years" line (their tooltip has the real stay).
  const maxDays = Y_CAP_DAYS;
  yScale = d3
    .scaleLog()
    .domain([1, maxDays + 1])
    .range([size.height - margin.bottom, margin.top]);

  dogs.forEach((dog) => (dog.y = yScale(Math.min(dog.days, Y_CAP_DAYS) + 1)));
  Object.values(VIEWS).forEach(placeColumns);
  if (makeRoomForFirstLabels()) Object.values(VIEWS).forEach(placeColumns);
  chooseDotSize();
  Object.values(VIEWS).forEach(layoutView);

  // Jump straight to the current view (no slide while resizing)
  if (slideTimer) slideTimer.stop();
  medianOpacity = 1;
  dogs.forEach((dog) => (dog.drawX = dog.x[currentView]));

  drawAxis(getMargins(), maxDays);
  paintDots();
  drawColumns(false);
}

function drawAxis(margin, maxDays) {
  // Skip a tick if it would sit too close to the last one kept (short charts)
  let lastY = Infinity;
  visibleTicks = DAY_TICKS.filter(function (tick) {
    const y = yScale(tick.days + 1);
    if (tick.days > maxDays || lastY - y < labelRoom.lineHeight) return false;
    lastY = y;
    return true;
  });

  gridLayer
    .selectAll("text")
    .data(visibleTicks)
    .join("text")
    .attr("class", "axis-label")
    .attr("x", margin.left - 8)
    .attr("y", (tick) => yScale(tick.days + 1))
    .attr("dy", "0.32em")
    .attr("text-anchor", "end")
    .text((tick) => tick.label);
}

// Paints the grid lines and every dot at its current drawX
function paintDots() {
  const margin = getMargins();
  context.clearRect(0, 0, size.width, size.height);

  context.strokeStyle = "#d9cfbf";
  context.lineWidth = 1;
  context.beginPath();
  visibleTicks.forEach(function (tick) {
    const y = Math.round(yScale(tick.days + 1)) + 0.5;
    context.moveTo(margin.left - 4, y);
    context.lineTo(size.width - margin.right, y);
  });
  context.stroke();

  // Each dot gets a ring the color of the background around it. Where dots
  // are spaced out the ring is invisible; where they crowd or overlap it cuts
  // them apart so every dot still reads as its own dot.
  // One path per coat color, so the style only changes a few times per frame.
  // While the pit bulls are hidden (or fading), they are painted in a pass
  // of their own at pitAlpha.
  COAT_GROUPS.forEach(function (group) {
    const passes = pitAlpha === 1 ? [[group.dogs, 1]] : [[group.otherDogs, 1], [group.pitDogs, pitAlpha]];
    passes.forEach(function ([list, alpha]) {
      if (alpha === 0) return;
      context.globalAlpha = alpha;
      context.beginPath();
      list.forEach(function (dog) {
        context.moveTo(dog.drawX + currentRadius + dotGap / 2, dog.y);
        context.arc(dog.drawX, dog.y, currentRadius + dotGap / 2, 0, Math.PI * 2);
      });
      context.strokeStyle = PANEL_COLOR;
      context.lineWidth = dotGap;
      context.stroke();

      context.beginPath();
      list.forEach(function (dog) {
        context.moveTo(dog.drawX + currentRadius, dog.y);
        context.arc(dog.drawX, dog.y, currentRadius, 0, Math.PI * 2);
      });
      context.fillStyle = group.fill;
      context.fill();

      // White dots would vanish into the cream background without an edge
      if (group.edge) {
        context.strokeStyle = group.edge;
        context.lineWidth = Math.min(0.7, currentRadius * 0.4);
        context.stroke();
      }
    });
  });
  context.globalAlpha = 1;

  paintMedianLines();

  // The clicked dog keeps a dark ring with a white edge until another is picked
  if (selectedDog) {
    context.beginPath();
    context.arc(selectedDog.drawX, selectedDog.y, currentRadius + 3.5, 0, Math.PI * 2);
    context.strokeStyle = "#ffffff";
    context.lineWidth = 5;
    context.stroke();
    context.strokeStyle = "#2a2520";
    context.lineWidth = 2.5;
    context.stroke();
  }

  if (hoveredDog) {
    context.beginPath();
    context.arc(hoveredDog.drawX, hoveredDog.y, currentRadius + 3, 0, Math.PI * 2);
    context.strokeStyle = "#b5532a";
    context.lineWidth = 2.5;
    context.stroke();
  }
}

// Median lines sit on top of the dots so they are easy to find. Each one is a
// dark line inside a wider white band, so it stands out from both the cream
// background and the dark dots. The one in fadedMedian is drawn see-through
// so the dots under it can be seen.
const MEDIAN_LINE_WIDTH = 3;
const MEDIAN_HALO_WIDTH = 7;
const FADED_MEDIAN_ALPHA = 0.15;

function paintMedianLines() {
  context.lineCap = "round";
  VIEWS[currentView].groups.forEach(function (group) {
    if (group.count === 0) return;
    const y = yScale(group.median + 1);
    context.globalAlpha = medianOpacity * (group === fadedMedian ? FADED_MEDIAN_ALPHA : 1);
    [["#ffffff", MEDIAN_HALO_WIDTH], ["#2a2520", MEDIAN_LINE_WIDTH]].forEach(function ([color, width]) {
      context.beginPath();
      context.moveTo(group.center - group.lineHalfWidth, y);
      context.lineTo(group.center + group.lineHalfWidth, y);
      context.strokeStyle = color;
      context.lineWidth = width;
      context.stroke();
    });
  });
  context.globalAlpha = 1;
  context.lineCap = "butt";
}

// Makes one group's median line and number see-through (or none, with null)
function setFadedMedian(group) {
  if (group === fadedMedian) return;
  fadedMedian = group;
  medianLayer.selectAll("g").classed("is-faded", (other) => other === group);
  if (size.width > 0) paintDots();
}

// The median line the pointer is on, if any
function medianLineAt(pointerX, pointerY) {
  const reach = MEDIAN_HALO_WIDTH / 2 + 3;
  return VIEWS[currentView].groups.find(function (group) {
    if (group.count === 0) return false;
    return Math.abs(pointerX - group.center) <= group.lineHalfWidth && Math.abs(pointerY - yScale(group.median + 1)) <= reach;
  });
}

// True when a dot is hidden under its column's median line or number
function isUnderMedian(dog) {
  const group = VIEWS[currentView].groups.find((g) => g.key === dog[VIEWS[currentView].field]);
  const lineY = yScale(group.median + 1);
  const underLine = Math.abs(dog.y - lineY) <= MEDIAN_HALO_WIDTH / 2 + currentRadius;
  const underNumber = dog.y < lineY && dog.y > lineY - labelRoom.lineHeight - 6 && Math.abs(dog.drawX - group.center) < labelRoom.lineHeight * 1.6;
  return underLine || underNumber ? group : null;
}

// Column labels and median marks for the current view
function drawColumns(animate) {
  const view = VIEWS[currentView];
  const margin = getMargins();
  const baseline = size.height - margin.bottom;
  const fade = animate && !reduceMotion ? 500 : 0;

  columnLayer.selectAll("*").remove();
  medianLayer.selectAll("*").remove();

  const columns = columnLayer
    .selectAll("g")
    .data(view.groups)
    .join("g")
    .attr("transform", (group) => `translate(${group.center}, ${baseline + LABEL_OFFSET})`);

  columns
    .append("text")
    .attr("class", "column-label")
    .attr("text-anchor", "end")
    .attr("dy", "0.7em")
    .attr("transform", `rotate(-${LABEL_ANGLE})`)
    .text(columnLabel);

  const medians = medianLayer
    .selectAll("g")
    .data(view.groups.filter((group) => group.count > 0))
    .join("g")
    .attr("transform", (group) => `translate(${group.center}, ${yScale(group.median + 1)})`)
    .classed("is-faded", (group) => group === fadedMedian);

  // (the median line itself is painted on the canvas, see paintMedianLines)
  medians
    .append("text")
    .attr("class", "median-label")
    .attr("text-anchor", "middle")
    .attr("y", -5)
    .text((group) => Math.round(group.median) + (group.band < labelRoom.lineHeight * 4.5 ? "d" : " days"));

  columnLayer.attr("opacity", 0).transition().duration(fade).attr("opacity", 1);
  medianLayer.attr("opacity", 0).transition().delay(fade).duration(fade).attr("opacity", 1);

  document.querySelector("#chart-title").textContent = view.title;
  writeSummary();
}

// What the chart shows right now, for screen readers
function writeSummary() {
  const view = VIEWS[currentView];
  document.querySelector("#chart-summary").textContent =
    view.title + ". " +
    view.groups.map((group) => `${group.label}: ${group.count} dogs, median ${Math.round(group.median)} days`).join(". ") + "." +
    (pitsHidden && view.key === "color" ? " Pit bull type dogs are hidden; the medians leave them out." : "");
}

// Slides every dot sideways to its column in the new view. y is not touched.
function showView(viewKey) {
  if (viewKey === currentView || !VIEWS[viewKey]) return;
  currentView = viewKey;
  setPitsHidden(false); // hiding the pit bulls only lasts while the coat color chart is up
  hideTooltip();
  fadedMedian = null; // the lines are redrawn for the new view below
  if (size.width === 0) return; // nothing drawn yet; resizeChart() will use currentView

  const duration = reduceMotion ? 0 : SLIDE_MS;
  const longestDelay = STAGGER_MS;
  dogs.forEach((dog) => (dog.slideFrom = dog.drawX));

  if (slideTimer) slideTimer.stop();
  slideTimer = d3.timer(function (elapsed) {
    dogs.forEach(function (dog) {
      let progress = duration === 0 ? 1 : (elapsed - dog.slideDelay) / duration;
      progress = Math.min(1, Math.max(0, progress));
      dog.drawX =
        progress === 1 ? dog.x[viewKey] : dog.slideFrom + (dog.x[viewKey] - dog.slideFrom) * d3.easeCubicInOut(progress);
    });
    medianOpacity = Math.min(1, elapsed / (duration + longestDelay));
    paintDots();
    if (elapsed >= duration + longestDelay) slideTimer.stop();
  });

  drawColumns(true);
  renderProfiles(); // the dog's column (and its median) changed
}

// ---------- Hiding the pit bulls (coat color step) ----------

// Hides or shows the pit bull dots on the coat color chart and moves each
// median line to the median with or without them. Nothing is removed from
// the data: the dots fade out where they are and fade back in.
function setPitsHidden(hidden) {
  if (hidden === pitsHidden) return;
  pitsHidden = hidden;

  const button = document.querySelector("#pit-toggle");
  button.setAttribute("aria-pressed", String(hidden));
  button.querySelector(".toggle-action").textContent = hidden ? "Click to undo" : "Click to see";

  // A hidden dog can't stay picked or hovered
  hideTooltip();
  if (hidden && selectedDog && selectedDog.breedGroup === "pit") selectDog(null);

  const groups = VIEWS.color.groups;
  const fromMedians = groups.map((group) => group.median);
  const toMedians = groups.map((group) => (hidden ? group.medianNoPit : group.medianAll));
  const fromAlpha = pitAlpha;
  const toAlpha = hidden ? 0 : 1;
  const duration = reduceMotion ? 0 : 700;
  const onChart = currentView === "color" && size.width > 0;

  // The median numbers slide along with the lines
  if (onChart) {
    medianLayer
      .selectAll("g")
      .transition()
      .duration(duration)
      .ease(d3.easeCubicInOut)
      .attr("transform", (group) => `translate(${group.center}, ${yScale((hidden ? group.medianNoPit : group.medianAll) + 1)})`)
      .select("text")
      .text((group) => Math.round(hidden ? group.medianNoPit : group.medianAll) + (group.band < labelRoom.lineHeight * 4.5 ? "d" : " days"));
  }

  if (pitTimer) pitTimer.stop();
  pitTimer = d3.timer(function (elapsed) {
    const progress = duration === 0 ? 1 : Math.min(1, elapsed / duration);
    const eased = d3.easeCubicInOut(progress);
    groups.forEach((group, index) => (group.median = fromMedians[index] + (toMedians[index] - fromMedians[index]) * eased));
    pitAlpha = fromAlpha + (toAlpha - fromAlpha) * eased;
    if (onChart) paintDots();
    if (progress === 1) {
      pitTimer.stop();
      if (onChart) {
        writeSummary();
        renderProfiles(); // the picked dog's median may have moved
      }
    }
  });
}

// ---------- Legend and step text ----------

function drawLegend() {
  const legend = document.querySelector("#legend");
  legend.innerHTML = "";
  COAT_GROUPS.forEach(function (group) {
    const item = document.createElement("li");
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = group.fill;
    item.append(swatch, group.label);
    legend.append(item);
  });
}

// ---------- Tooltip ----------

function describeAge(years) {
  if (years < 1) return Math.max(1, Math.round(years * 12)) + " months old";
  return Math.round(years) + (Math.round(years) === 1 ? " year old" : " years old");
}

function describeStay(days) {
  if (days < 1) return "less than a day";
  return Math.round(days) + (Math.round(days) === 1 ? " day" : " days");
}

// Finds the dot closest to the pointer and shows its details
// The dot nearest to a pointer event, if the pointer is close enough to it
function dogAt(event) {
  const box = chartBox.getBoundingClientRect();
  const pointerX = event.clientX - box.left;
  const pointerY = event.clientY - box.top;
  const distance = (dog) => (dog.drawX - pointerX) ** 2 + (dog.y - pointerY) ** 2;
  const shown = pitAlpha < 0.5 ? dogs.filter((dog) => dog.breedGroup !== "pit") : dogs;
  const nearest = d3.least(shown, distance);
  const reach = currentRadius + 6;
  return nearest && distance(nearest) <= reach * reach ? nearest : null;
}

function handlePointerMove(event) {
  const box = chartBox.getBoundingClientRect();
  const pointerX = event.clientX - box.left;
  const pointerY = event.clientY - box.top;

  const nearest = dogAt(event);
  if (nearest) {
    if (nearest !== hoveredDog) showTooltip(nearest);
  } else {
    hideTooltip();
  }

  // Fade the median line when the pointer is on it, or when the chosen dot
  // is underneath it
  setFadedMedian(medianLineAt(pointerX, pointerY) || (hoveredDog && isUnderMedian(hoveredDog)) || null);
}

// A finger lifting off the screen also counts as "leaving" the chart, which
// would hide a tapped dot right away; only a mouse leaving should do that
function handlePointerLeave(event) {
  if (event.pointerType !== "mouse") return;
  hideTooltip();
  setFadedMedian(null);
}

function showTooltip(dog) {
  hoveredDog = dog;
  paintDots();

  const coat = dog.secondaryColor ? `${dog.color} and ${dog.secondaryColor}` : dog.color;
  tooltip.innerHTML = "";
  const name = document.createElement("strong");
  name.textContent = dog.name || "Unnamed " + dog.type.toLowerCase();
  tooltip.append(
    name,
    `${dog.breed}, ${coat.toLowerCase()}`,
    document.createElement("br"),
    `${describeAge(dog.ageYears)} at arrival`,
    document.createElement("br"),
    `In shelter ${describeStay(dog.days)} · ${dog.outcome}`
  );
  tooltip.hidden = false;

  // Keep the tooltip inside the chart box
  const left = Math.min(Math.max(dog.drawX - tooltip.offsetWidth / 2, 4), size.width - tooltip.offsetWidth - 4);
  const above = dog.y - tooltip.offsetHeight - 12;
  tooltip.style.left = left + "px";
  tooltip.style.top = (above < 0 ? dog.y + 14 : above) + "px";
}

function hideTooltip() {
  if (!hoveredDog) return;
  hoveredDog = null;
  tooltip.hidden = true;
  if (size.width > 0) paintDots();
}

// ---------- The dog card under the photo ----------

// One stand-in photo per breed group (web-sized copies in images/cards/).
// "position" is where to center the crop so the dog's face stays in frame.
const BREED_PHOTOS = {
  pit: { name: "a pit bull type dog", alt: "A brindle pit bull type dog with a white chest, smiling at the camera", position: "50% 35%" },
  retriever: { name: "a Lab", alt: "A yellow Labrador retriever sitting on artificial grass", position: "50% 25%" },
  shepherd: { name: "a shepherd", alt: "A black and tan German shepherd lying on grass, looking up", position: "50% 40%" },
  small: { name: "a small breed dog", alt: "A small tricolor dog with big upright ears", position: "50% 40%" },
  guardian: { name: "a mastiff", alt: "A large fawn mastiff with a dark muzzle, sitting in a shelter yard", position: "50% 30%" },
  herding: { name: "a herding dog", alt: "A brown and white border collie tilting its head", position: "55% 50%" },
  hound: { name: "a hound", alt: "A black and tan coonhound with long ears, standing on grass", position: "55% 30%" },
  northern: { name: "a husky", alt: "A red and white husky with pale blue eyes", position: "50% 40%" },
  other: { name: "a mixed breed dog", alt: "A reddish brown mixed breed dog with a purple collar, looking up", position: "50% 35%" },
};
const DEFAULT_PHOTO = "pit"; // shown until a dog is picked

// Every step has its own copy of the photo; all of them show the picked
// dog's breed group. Only the first copy has alt text, so a screen reader
// doesn't hear the same description four times.
function updatePhotos() {
  const key = selectedDog ? selectedDog.breedGroup : DEFAULT_PHOTO;
  const photo = BREED_PHOTOS[key];
  document.querySelectorAll(".step-photo img").forEach(function (img, index) {
    img.style.objectPosition = photo.position;
    if ((img.dataset.breed || DEFAULT_PHOTO) === key) return; // the HTML starts on the pit bull photo
    img.dataset.breed = key;
    img.alt = index === 0 ? photo.alt : "";
    // Fade the old picture out, swap it, fade the new one in once it loads
    img.classList.add("is-swapping");
    img.onload = img.onerror = () => img.classList.remove("is-swapping");
    img.src = `images/cards/${key}.jpg`;
  });
}

// Clicking (or tapping) a dot picks that dog. Its record fills the card under
// the dog photo beside the chart. Clicking empty chart space keeps the
// current dog, so a near miss doesn't wipe the card.
function handleChartClick(event) {
  const dog = dogAt(event);
  if (dog) selectDog(dog);
}

function selectDog(dog) {
  selectedDog = dog;
  if (size.width > 0) paintDots();
  renderProfiles();
  updatePhotos();
  document.querySelector("#dog-announcer").textContent = dog ? profileSentence(dog) : "";
}

// Where a stay sits on the chart's own y scale, as 0-100% (same log stretch)
function stayPercent(days) {
  return (100 * Math.log(Math.min(days, Y_CAP_DAYS) + 1)) / Math.log(Y_CAP_DAYS + 1);
}

// The dog's column in the view that is on screen, and its median
function groupOfDog(dog) {
  const view = VIEWS[currentView];
  return view.groups.find((group) => group.key === dog[view.field]);
}

function compareToMedian(dog) {
  const group = groupOfDog(dog);
  const median = Math.round(group.median);
  const gap = Math.round(dog.days) - median;
  const name = group.compareName || group.label.toLowerCase();
  if (gap === 0) return `Right at the ${name} median of ${median} days.`;
  const amount = Math.abs(gap) + (Math.abs(gap) === 1 ? " day" : " days");
  return `${amount} ${gap > 0 ? "longer" : "shorter"} than the ${name} median of ${median}.`;
}

function profileSentence(dog) {
  return `${dog.name || "Unnamed dog"} waited ${describeStay(dog.days)}. ${compareToMedian(dog)}`;
}

function addLine(parent, className, text) {
  const line = document.createElement("p");
  line.className = className;
  line.textContent = text;
  parent.append(line);
  return line;
}

// Every step has its own copy of the photo, so every caption is filled in;
// only the one beside the current step is visible
function renderProfiles() {
  document.querySelectorAll(".dog-profile").forEach(function (caption) {
    caption.innerHTML = "";
    caption.classList.toggle("is-empty", !selectedDog);

    if (!selectedDog) {
      addLine(caption, "profile-name", "Meet a dog");
      addLine(caption, "profile-wait", "Click or tap any dot on the chart and that dog's story shows here.");
      return;
    }

    const dog = selectedDog;
    const group = groupOfDog(dog);
    const coat = dog.secondaryColor ? `${dog.color} and ${dog.secondaryColor}` : dog.color;
    addLine(caption, "profile-name", dog.name || "Unnamed " + dog.type.toLowerCase());
    addLine(caption, "profile-wait", "Waited " + describeStay(dog.days));

    // A small copy of the chart's y axis, laid flat: where this dog's wait
    // sits next to the median of its column
    const meter = document.createElement("div");
    meter.className = "profile-meter";
    meter.setAttribute("aria-hidden", "true");
    const medianMark = document.createElement("span");
    medianMark.className = "meter-median";
    medianMark.style.left = stayPercent(group.median) + "%";
    const dogMark = document.createElement("span");
    dogMark.className = "meter-dog";
    dogMark.style.left = stayPercent(dog.days) + "%";
    dogMark.style.background = COAT_GROUPS.find((coatGroup) => coatGroup.key === dog.coatGroup).fill;
    meter.append(medianMark, dogMark);
    const scale = document.createElement("div");
    scale.className = "meter-scale";
    scale.setAttribute("aria-hidden", "true");
    scale.append(Object.assign(document.createElement("span"), { textContent: "Same day" }));
    scale.append(Object.assign(document.createElement("span"), { textContent: "2+ years" }));
    caption.append(meter, scale);

    addLine(caption, "profile-compare", compareToMedian(dog));
    addLine(caption, "profile-details", `${dog.breed} · ${coat.toLowerCase()} · ${describeAge(dog.ageYears)} at arrival`);
    addLine(caption, "profile-note", `Stand-in photo of ${BREED_PHOTOS[dog.breedGroup].name}. The details are this dog's shelter record.`);
  });
}

// ---------- Scroll steps ----------

const FADE_OUT_MS = 300; // matches the step fade in style.css (roughly)
let activeStep = null;
let stepTimers = [];

// The active step is the last one whose top edge has crossed a trigger line.
// The line is low on the screen, so a step turns on while its blurb is still
// coming up into view; by the time the blurb reaches its resting place
// (centered on desktop, just under the chart on phones) it has faded in.
function updateActiveStep() {
  const steps = Array.from(document.querySelectorAll(".step"));
  const isDesktop = window.matchMedia("(min-width: 1100px)").matches; // same breakpoint as style.css
  const triggerLine = window.innerHeight * (isDesktop ? 0.75 : 0.98);

  // No step yet (still reading the header): nothing is shown
  let active = null;
  steps.forEach(function (step) {
    if (step.getBoundingClientRect().top < triggerLine) active = step;
  });
  // Past the end of the last step: its blurb fades out at the same point the
  // others do (when the next step would have started), but the chart keeps
  // its view while the reader scrolls on to the footer
  const lastStep = steps[steps.length - 1];
  if (active === lastStep && lastStep.getBoundingClientRect().bottom < triggerLine) active = PAST_LAST_STEP;
  activateStep(active);
  pageReady = true;
}

const PAST_LAST_STEP = { dataset: {} }; // stands in for "no blurb, keep the chart as it is"

// Order of events when the step changes:
//   1. the old card and photo fade out
//   2. the dots slide to their new columns (only if the view changes)
//   3. the new card and photo fade in from their own sides while the dots
//      are still moving (waiting for the slide to finish felt late)
// Every step changes the view, and every blurb (the first one too) uses the
// same timing, so they all phase in the same way.
const FADE_IN_AT_MS = FADE_OUT_MS + SLIDE_MS * 0.3;
let pageReady = false; // false only for the very first check, as the page loads

function activateStep(step) {
  if (step === activeStep) return;
  activeStep = step;

  stepTimers.forEach(clearTimeout);
  stepTimers = [];
  document.querySelectorAll(".step.is-shown").forEach((other) => other.classList.remove("is-shown"));
  // Scrolled back above the first step: hide the blurbs and put the chart
  // back to the first step's view, ready for when the reader comes down again
  if (!step) {
    stepTimers.push(setTimeout(() => showView(document.querySelector(".step").dataset.view), FADE_OUT_MS));
    return;
  }

  if (step === PAST_LAST_STEP) return;

  // Page opened (or reloaded) part way down: show that step straight away.
  // Opened at the very top, the first blurb fades in like every other one.
  if ((!pageReady && window.scrollY > 0) || reduceMotion) {
    showView(step.dataset.view);
    step.classList.add("is-shown");
    return;
  }

  stepTimers.push(setTimeout(() => showView(step.dataset.view), FADE_OUT_MS));
  stepTimers.push(setTimeout(() => step.classList.add("is-shown"), FADE_IN_AT_MS));
}

// ---------- Start ----------

async function start() {
  try {
    dogs = await loadDogs();
  } catch (error) {
    document.querySelector("#chart-title").textContent = "Sorry, the shelter data could not be loaded.";
    console.error(error);
    return;
  }

  // Each coat group keeps its own list of dogs so they can be painted together
  COAT_GROUPS.forEach(function (group) {
    group.dogs = dogs.filter((dog) => dog.coatGroup === group.key);
    group.pitDogs = group.dogs.filter((dog) => dog.breedGroup === "pit");
    group.otherDogs = group.dogs.filter((dog) => dog.breedGroup !== "pit");
  });

  // Group sizes and medians depend only on the data, so they
  // are worked out once here
  Object.values(VIEWS).forEach(function (view) {
    view.groups.forEach(function (group) {
      const members = dogs.filter((dog) => dog[view.field] === group.key);
      group.count = members.length;
      setGroupMedians(view, group, members);
    });
  });

  drawLegend();
  document.querySelectorAll(".step-photo").forEach(function (figure) {
    const caption = document.createElement("figcaption");
    caption.className = "dog-profile";
    figure.append(caption);
  });
  renderProfiles();
  document.querySelector("#dog-count").textContent = dogs.length.toLocaleString("en-US");
  // The observer fires once right away, and again whenever the chart box changes size
  new ResizeObserver(resizeChart).observe(chartBox);
  updateActiveStep();
  window.addEventListener("scroll", updateActiveStep, { passive: true });
  chartBox.addEventListener("pointermove", handlePointerMove);
  chartBox.addEventListener("pointerdown", handlePointerMove); // taps on phones
  chartBox.addEventListener("click", handleChartClick);
  chartBox.addEventListener("pointerleave", handlePointerLeave);
  document.querySelector("#pit-toggle").addEventListener("click", () => setPitsHidden(!pitsHidden));
  // Tapping anywhere outside the chart closes a tapped dot's details
  document.addEventListener("pointerdown", function (event) {
    if (!chartBox.contains(event.target)) {
      hideTooltip();
      setFadedMedian(null);
    }
  });
}

start();
