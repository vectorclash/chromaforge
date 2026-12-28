// Pure placement/view helpers for the Printful mockup pipeline.
//
// Split out of lib/printful.js for the same reason printfulMockupConfig.js was: that module
// imports the Supabase client, so anything living in it can only run inside Vite. These three
// functions are pure data transforms with no dependencies, and scripts/check-printful-mockups.mjs
// needs to exercise the REAL ones -- a checker that reimplements the logic it is checking will
// drift away from the code it is supposed to protect, which is the entire point of the exercise.
//
// lib/printful.js re-exports all three, so existing imports are unchanged.

// Which placements the chosen variant needs, as [placementKey, printfileId] pairs.
//
// **Both callers now pass no filter** -- checkout (ProductPage) and the mockup preview
// (useMockup) resolve the identical set, so a preview is a preview of the order (Aaron,
// 2026-08-29: "all mockups should be sending all the same pieces that a final order sends").
//
// It used to narrow mockups to PRODUCT_MOCKUP_CONFIG's `placements`, a hand-curated list of what
// a v2 mockup STYLE could photograph. That list stopped being true at the v1 migration -- v1
// returns every camera angle a product has rather than the two we hand-picked -- and the drift
// cost real, customer-visible views: the mesh shorts' entire back panel, the track jacket's
// collar band, and every product's label placements, one of which (the shorts' `label_outside`)
// is a **visible 3in patch on the front of the leg** that customers were buying without ever
// seeing it. Measured on a controlled pair, submitting it changes 9,333 px of the front photo.
// Two beliefs that justified the curation were retested on v1 the same day and are both FALSE
// now, so don't reinstate a filter on their authority: the bandana (630) does NOT reject
// `label_inside` (that 400 was v2), and the track jacket (801) does NOT fail when `details` is
// combined with the sleeves (also v2). There are currently no placements any product rejects.
//
// `placementFilter` is kept because it is what makes the "no filter" contract explicit at both
// call sites and gives a future product an escape hatch if Printful ever does reject one -- but
// a filter here means a customer can buy a panel they were never shown, so it needs a reason and
// a retest date, and scripts/check-printful-mockups.mjs asserts nothing is quietly dropped.
export function resolvePlacementEntries(printfileSpecs, variant, placementFilter) {
  const variantPrintfiles = printfileSpecs.variant_printfiles.find(v => v.variant_id === variant.id);
  if (!variantPrintfiles) return null;
  return Object.entries(variantPrintfiles.placements).filter(
    ([key]) => !placementFilter || placementFilter.includes(key)
  );
}

// What a MOCKUP submits, as the same [placementKey, printfileId] pairs. It is deliberately the
// unfiltered order set: a preview is a preview of the order (Aaron, 2026-08-29).
//
// This exists as a named function rather than an inline `resolvePlacementEntries(specs, variant)`
// at each call site so that "what a mockup submits" has exactly ONE definition, which
// scripts/check-printful-mockups.mjs imports and asserts against the order set. Without that, the
// check comparing the two would be comparing a call to itself -- a tautology that would pass
// forever, including on the day someone reintroduces a filter.
//
// If Printful ever genuinely rejects a placement for some product, narrow it HERE, per product,
// with the reason and the date it was last retested -- and teach the checker about the exception
// so it stays visible. Do not narrow it at a call site. Two such exclusions existed on v2 and both
// were retested on v1 on 2026-08-29 and had expired: the bandana (630) accepts `label_inside`, and
// the track jacket (801) accepts `details` alongside the sleeves.
export function mockupPlacementEntries(printfileSpecs, variant, cfg) {
  void cfg; // no product needs an exclusion today; kept so adding one needs no call-site change
  return resolvePlacementEntries(printfileSpecs, variant);
}

// The `files` array for a v1 mockup task: one entry per placement, each carrying the artwork URL
// and the print area it fills. `position` is REQUIRED by v1 (the task 400s with "Position field
// is missing" without it) and is built here rather than in the Edge Function because
// `printfileSpecs` is already in the browser's hands -- it was fetched to render the artwork in
// the first place, so deriving it server-side would mean a second Printful round trip for numbers
// we already hold.
//
// The window is always the FULL print area (top/left 0, width/height = the printfile's own
// dimensions), which is the same "fill the whole printfile" rule the real order path uses. That
// is what keeps a preview honest: the mockup and the print file are framed alike.
export function buildMockupFiles(entries, printfileSpecs, urlsByPlacement) {
  return entries
    .filter(([placementKey]) => urlsByPlacement[placementKey])
    .map(([placementKey, printfileId]) => {
      const spec = printfileSpecs.printfiles.find(f => f.printfile_id === printfileId);
      if (!spec) throw new Error(`No printfile ${printfileId} for placement ${placementKey}`);
      return {
        placement: placementKey,
        image_url: urlsByPlacement[placementKey],
        position: {
          area_width: spec.width,
          area_height: spec.height,
          width: spec.width,
          height: spec.height,
          top: 0,
          left: 0
        }
      };
    });
}

// Splits a placement key or a view title into lowercase words ("outside_front" and
// "Right Front Outside" both yield outside/front), so a view can be matched against the
// placements it depicts without hardcoding Printful's title strings.
function placementWords(text) {
  return String(text).toLowerCase().split(/[^a-z]+/).filter(Boolean);
}

// Drops views of placements we sent no artwork for. v1 returns every camera angle a product has,
// not only the ones the submitted files cover -- so the reversible bucket hat, whose mockup set is
// the two OUTSIDE placements when there is no second design, came back with 8 views of which 4
// showed a blank white hat. v2 never exposed this because we hand-picked two style ids.
//
// The rule is derived rather than hardcoded: take the words of every placement the product HAS but
// we did NOT submit, subtract the words of the ones we did, and drop any view whose title uses a
// remaining word. On the hat that leaves {inside, label} and removes exactly the four blanks; on a
// product where we submit everything, the set is empty and nothing is dropped.
//
// A submitted LABEL says nothing about which views to keep: the hat's label_inside carries the word
// "inside", which kept its four inside photos, and they filled the strip ahead of every on-model one.
export function hideUnsubmittedViews(views, entries, printfileSpecs) {
  const submitted = new Set(
    entries
      .filter(([placement]) => !placement.startsWith('label_'))
      .flatMap(([placement]) => placementWords(placement))
  );
  const all = Object.keys(printfileSpecs?.available_placements || {});
  const submittedKeys = new Set(entries.map(([placement]) => placement));
  const hidden = new Set();
  for (const placement of all) {
    if (submittedKeys.has(placement)) continue;
    for (const word of placementWords(placement)) if (!submitted.has(word)) hidden.add(word);
  }
  if (!hidden.size) return views;
  const kept = views.filter(v => !placementWords(v.display_name).some(w => hidden.has(w)));
  // Never hand back nothing: if the rule somehow matched every view, a blank filmstrip is worse
  // than a wrong-looking one, and the customer still needs something to approve.
  return kept.length ? kept : views;
}

// Every product's front placement key ('front', 'default' on t-shirts, or 'outside_front' on the
// reversible bucket hat, whose four faces are all named for which side they are on).
//
// 'outside_front' was missing until 2026-08-29 and it was a real, customer-visible bug: this key is
// what resolves the FRONT SHEET a `label_outside` mark samples to choose its ink, so on the hat the
// spec came back null, sampleLabelBackdrop bailed, and the outside label printed the dark ink over
// any artwork however dark it was -- while the inside label, which resolves its face through
// `secondaryPlacements` instead, correctly went light. One hat, two marks, opposite inks. Nothing
// else this key feeds changes for the hat: it has no 'pocket' placement and no pocketCrop.
//
// IT LIVES HERE, BESIDE labelBackdropChoice, BECAUSE THAT IS WHAT LET THE BUG SHIP. The choice
// function TAKES frontKey as an input, so check-label-backdrop.mjs could pin every branch of it
// green while the real caller in lib/printful.js -- which cannot run in plain Node, since it
// imports the Supabase client -- derived that input as null. Same lesson as
// mockupPlacementEntries: a checker can only compare against the world if the thing it imports is
// the thing the app runs.
const FRONT_PLACEMENT_KEYS = ['front', 'default', 'outside_front'];

export function frontPlacementKey(entries) {
  const entry = entries.find(([key]) => FRONT_PLACEMENT_KEYS.includes(key));
  return entry?.[0] ?? null;
}

// Which artwork a label mark is printed over, and therefore how it should be drawn. Pulled out as a
// pure function so the choice is testable without a canvas, a network call or a Supabase client --
// the wiring is the part that was easy to get wrong, not the sampling.
//
// Two labels, two different backdrops, and that is the whole point: `label_outside` sits on the
// front face, `label_inside` on the inside face, and on the reversible bucket hat those carry
// DIFFERENT designs whenever the customer has picked a second one. Sampling the front for both
// would have chosen the inside mark's ink from artwork that is not underneath it.
//
// `transparent` false means the mark paints its own dark panel and is legible by construction -- a
// sewn-in tag on a garment whose inside nobody sees. A region is what says otherwise.
export function labelBackdropChoice(placementKey, opts) {
  const {
    design,
    secondaryDesign = null,
    hasSecondary = false,
    frontKey = null,
    frontSpec = null,
    insideFaceKey = null,
    insideFaceSpec = null,
    labelOutsideRegion = null,
    labelInsideRegion = null
  } = opts;
  const insideLabel = placementKey === 'label_inside';
  const region = insideLabel ? labelInsideRegion : labelOutsideRegion;
  const overArtwork = placementKey === 'label_outside' || (insideLabel && !!labelInsideRegion);
  return {
    transparent: overArtwork,
    region: overArtwork ? region : null,
    backdropKey: insideLabel ? insideFaceKey || frontKey : frontKey,
    backdropDesign: insideLabel && hasSecondary ? secondaryDesign : design,
    backdropSpec: insideLabel ? insideFaceSpec || frontSpec : frontSpec
  };
}


// The labels a customer can SEE -- printed over the artwork rather than sewn inside: every
// `label_outside`, and `label_inside` where the product prints it as a visible patch (the reversible
// bucket hat, which has a labelInsideRegion). These are the ones the product page's Logo option
// turns off (Aaron, 2026-11-16: the mark "feels like too much", off by default). A sewn-in tag is
// never one of them: nobody sees it, and it stays on every order.
export function isVisibleLogo(placementKey, labelInsideRegion = null) {
  return placementKey === 'label_outside' || (placementKey === 'label_inside' && !!labelInsideRegion);
}
