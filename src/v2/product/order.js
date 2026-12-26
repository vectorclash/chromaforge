// What can be chosen about a product, what those choices mean for its print, and the order made from them.
// The photos, the panels and the order all read printOptions, so what is bought is what was shown.
import { createCheckoutSession } from '../../lib/checkout';
import {
  describePrintFileStrategy,
  getGeometryPlacementOptions,
  getHatWrap,
  getLabelInsideRegion,
  getLabelOutsideRegion,
  getLegPanel,
  getLegWrap,
  getMirrorPlacements,
  getSecondaryDesignConfig,
  hasTwoLegCanvas,
  renderAndUploadPrintFiles,
  resolvePlacementEntries,
  uploadMockupSourceImage
} from '../../lib/printful';
import { instantMockupBlob, instantMockupKey } from '../../lib/instantMockupStore';
import { guessShippingRegion } from '../../lib/regionGuess';
import { toCompactDesign } from '../../render/compactDesign';

export const firstChoices = cfg => ({
  off: [], // panels with their shapes switched off
  legs: 'front', // two-legged products: 'front' (one piece across both), 'detailed', 'oversized'
  scale: cfg.defaultGeometryScale ?? null,
  mirror: true,
  logo: false,
  stitch: cfg.productOptions?.[0]?.value ?? null
});

// An order being put together when its maker is sent to sign in, for this tab
const HELD = 'cf-order-held';
export function holdOrder(order) {
  try {
    if (order) sessionStorage.setItem(HELD, JSON.stringify(order));
    else sessionStorage.removeItem(HELD);
  } catch {
    // Blocked: they choose again
  }
}
/** @param {string | number} id the product it has to be for */
export function heldOrder(id) {
  try {
    const order = JSON.parse(sessionStorage.getItem(HELD) ?? 'null');
    return order && String(order.id) === String(id) ? order : null;
  } catch {
    return null;
  }
}

/** `second`: a different design for the other face of a reversible product, or null */
export function printOptions(cfg, choices, second = null) {
  const twoLegs = hasTwoLegCanvas(cfg);
  const legWrap = twoLegs && choices.legs === 'front' ? getLegWrap(cfg) : null;
  return {
    geometryPlacements: new Set(
      getGeometryPlacementOptions(cfg)
        .map(o => o.key)
        .filter(k => !choices.off.includes(k))
    ),
    geometryLayout: twoLegs && !legWrap ? 'mirror' : null,
    sizeFrame: choices.legs === 'detailed' ? getLegPanel(cfg) : null,
    geometryScale: cfg.geometryScaleOptions?.find(o => o.key === choices.scale)?.value ?? 1,
    legSymmetry: false,
    legWrap,
    labelOutsideRegion: getLabelOutsideRegion(cfg),
    labelInsideRegion: getLabelInsideRegion(cfg),
    logo: choices.logo,
    mirrorPlacements: choices.mirror ? getMirrorPlacements(cfg) : null,
    secondaryDesign: second,
    secondaryPlacements: getSecondaryDesignConfig(cfg)?.placements || null
  };
}

// As an order line reads: a color that is only a finish says so ("L / Black stitching"), or it would promise a
// black jacket
export function variantLabel(cfg, variants, variant) {
  const colors = new Set(variants.map(v => v.color).filter(Boolean));
  if (colors.size < 2 || !variant.color) return `${variant.size}`;
  const kind =
    cfg.colorLabel && cfg.colorLabel !== 'Color' ? ` ${cfg.colorLabel.toLowerCase()}` : '';
  return `${variant.size} / ${variant.color}${kind}`;
}

// Starts checkout and resolves to { url, orderId, picture }. Print files are made after payment: this only describes
// them, and draws the small label marks. `picture` is the photo they bought from, for the page they come back to.
export async function startOrder({
  cfg,
  product,
  variants,
  variant,
  specs,
  design,
  options,
  stitch,
  quantity,
  photo
}) {
  const entries = resolvePlacementEntries(specs, variant);
  if (!entries) throw new Error('No printfile mapping for this variant.');
  // The photo on screen, somewhere Stripe can show it from. Never what stops an order. Sent beside the labels:
  // the customer is waiting on both.
  const blob =
    photo &&
    instantMockupBlob(
      instantMockupKey(product.id, design, options, photo.view, photo.config, true)
    );
  const sent = blob
    ? uploadMockupSourceImage(blob, `instant-${product.id}`).catch(e => {
        console.warn('Photo upload failed, using the stock photo:', e);
        return product.image;
      })
    : product.image;
  const made = await renderAndUploadPrintFiles(entries, {
    printfileSpecs: specs,
    design,
    renderOne: describePrintFileStrategy,
    pocketCrop: cfg.pocketCrop || null,
    hatWrap: getHatWrap(cfg),
    ...options
  });
  const printFileUrls = {};
  const printJobs = {};
  for (const [key, value] of Object.entries(made)) {
    if (typeof value === 'string') printFileUrls[key] = value;
    else printJobs[key] = value.job;
  }
  const mockupImageUrl = await sent;
  const session = await createCheckoutSession({
    productId: product.id,
    productTitle: product.title,
    variantId: variant.id,
    variantLabel: variantLabel(cfg, variants, variant),
    quantity,
    design: toCompactDesign(design),
    secondaryDesign: options.secondaryDesign ? toCompactDesign(options.secondaryDesign) : null,
    printFileUrls,
    printJobs,
    productOptions: stitch ? [{ name: 'stitch_color', value: stitch }] : cfg.productOptions,
    mockupImageUrl,
    guessedRegion: guessShippingRegion()
  });
  return { ...session, picture: mockupImageUrl };
}
