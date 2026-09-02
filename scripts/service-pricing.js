/**
 * Services whose price depends on what the customer brings in.
 *
 * A repair is worth a fraction of the thing being repaired; etching a rune is
 * priced off the rune, not off a flat fee. Both need the customer's own item in
 * hand before anyone can name a number, so those services carry a `pricing`
 * block and the buyer drags the relevant items onto the service before paying.
 *
 *   flat           the original behaviour — priceCp, times quantity
 *   percentOfItem  one slot: baseCp + percent% of the dropped item
 *   runeWork       two slots: baseCp + percent% of the *rune*, with the target
 *                  item dropped too so both parties can see what is being worked
 *
 * Percentages round up: a shop does not eat a fraction of a copper.
 */
import { MODULE_ID, priceToCopper, formatCopper } from "./merchant-store.js";

export const PRICING_MODES = ["flat", "percentOfItem", "runeWork"];

/** Slot definitions per mode. `priced` marks the slot the percentage is taken from. */
export const PRICING_SLOTS = {
  flat: [],
  percentOfItem: [
    { key: "item", labelKey: "PF2E_CINEMATIC_MERCHANT.pricing.slot.item", priced: true },
  ],
  runeWork: [
    { key: "rune", labelKey: "PF2E_CINEMATIC_MERCHANT.pricing.slot.rune", priced: true },
    { key: "item", labelKey: "PF2E_CINEMATIC_MERCHANT.pricing.slot.target", priced: false },
  ],
};

export function normalizePricing(pricing) {
  const mode = PRICING_MODES.includes(pricing?.mode) ? pricing.mode : "flat";
  return {
    mode,
    baseCp: Math.max(0, Math.floor(Number(pricing?.baseCp ?? 0)) || 0),
    percent: Math.max(0, Number(pricing?.percent ?? 0) || 0),
  };
}

export function servicePricing(service) {
  return normalizePricing(service?.pricing);
}

export function isDynamic(service) {
  return servicePricing(service).mode !== "flat";
}

export function slotsFor(service) {
  return PRICING_SLOTS[servicePricing(service).mode] ?? [];
}

/** The unit price in copper, given whatever has been dropped so far. */
export function computeServicePriceCp(service, dropped = {}) {
  const p = servicePricing(service);
  if (p.mode === "flat") return Math.max(0, Number(service.priceCp ?? 0) || 0);

  const pricedSlot = slotsFor(service).find(s => s.priced);
  const source = pricedSlot ? dropped[pricedSlot.key] : null;
  if (!source) return null;                       // nothing to price off yet
  const sourceCp = priceToCopper(source.system?.price);
  return p.baseCp + Math.ceil(sourceCp * (p.percent / 100));
}

/** Human-readable sum, for showing the customer how the number was reached. */
export function explainPrice(service, dropped = {}) {
  const p = servicePricing(service);
  if (p.mode === "flat") return null;
  const pricedSlot = slotsFor(service).find(s => s.priced);
  const source = pricedSlot ? dropped[pricedSlot.key] : null;
  if (!source) return null;
  const sourceCp = priceToCopper(source.system?.price);
  const pct = Math.ceil(sourceCp * (p.percent / 100));
  const parts = [];
  if (p.baseCp) parts.push(formatCopper(p.baseCp));
  parts.push(`${p.percent}% of ${formatCopper(sourceCp)} (${formatCopper(pct)})`);
  return parts.join(" + ");
}

/**
 * Resolve a Foundry drop payload to an Item the shop can price.
 * Returns null for anything that is not a priced item — a dropped actor,
 * a journal page, a spell.
 */
export async function itemFromDrop(dataTransfer) {
  let data;
  try {
    data = JSON.parse(dataTransfer.getData("text/plain"));
  } catch {
    return null;
  }
  if (data?.type !== "Item") return null;
  const doc = data.uuid ? await fromUuid(data.uuid) : null;
  if (!doc || doc.documentName !== "Item") return null;
  if (doc.system?.price === undefined) return null;   // not a physical item
  return doc;
}

export { MODULE_ID };

/* --------------------------------------------------------------- rune work --
 * Etching actually does the work: the rune goes onto the weapon and the stone
 * is destroyed, which is what the runestone's own rules text says happens.
 *
 * The rune has to be one the PF2e system knows. Homebrew runes are registered
 * in Settings → PF2e → Homebrew Elements → Weapon Property Runes; a slug that
 * is not registered would leave the weapon carrying a rune nothing can resolve,
 * so this refuses the job instead and says why.
 */

/** The rune a runestone carries: an explicit flag first, else its name. */
export function runeSlugFromStone(stone) {
  const flagged = stone?.getFlag?.("dtd-pf2e", "rune") ?? stone?.flags?.["dtd-pf2e"]?.rune;
  if (flagged) return String(flagged);
  const m = /^\s*Runestone\s*\(([^)]+)\)/i.exec(stone?.name ?? "");
  return m ? m[1].trim().toLowerCase().replace(/\s+/g, "-") : null;
}

function runeTable(target) {
  return target?.type === "armor"
    ? (CONFIG.PF2E?.armorPropertyRunes ?? {})
    : (CONFIG.PF2E?.weaponPropertyRunes ?? {});
}

/**
 * Can this job be done? Returns { ok: true } or { ok: false, reason } with a
 * localised reason, checked *before* any coin changes hands.
 */
export function checkRuneWork(stone, target, buyer) {
  const L = (k, d = {}) => game.i18n.format(`PF2E_CINEMATIC_MERCHANT.rune.${k}`, d);
  if (!stone || !target) return { ok: false, reason: L("needBoth") };
  if (!["weapon", "armor", "shield"].includes(target.type)) return { ok: false, reason: L("badTarget") };
  if (target.parent?.id !== buyer?.id) return { ok: false, reason: L("notYours", { name: target.name }) };
  if (stone.parent?.id !== buyer?.id) return { ok: false, reason: L("notYours", { name: stone.name }) };

  const slug = runeSlugFromStone(stone);
  if (!slug) return { ok: false, reason: L("noRune", { name: stone.name }) };
  if (!(slug in runeTable(target))) return { ok: false, reason: L("unregistered", { slug }) };

  const runes = target.system?.runes ?? {};
  const held = [...(runes.property ?? [])];
  if (held.includes(slug)) return { ok: false, reason: L("already", { slug }) };
  const capacity = Math.max(0, Number(runes.potency ?? 0));
  if (held.length >= capacity) return { ok: false, reason: L("noSlots", { capacity }) };

  return { ok: true, slug, held };
}

/** Etch the rune on and destroy the stone. Assumes checkRuneWork passed. */
export async function applyRuneWork(stone, target, slug, held) {
  await target.update({ "system.runes.property": [...held, slug] });
  const qty = Number(stone.system?.quantity ?? 1);
  if (qty > 1) await stone.update({ "system.quantity": qty - 1 });
  else await stone.delete();
}
