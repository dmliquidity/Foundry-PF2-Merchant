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
 * Etching does the work: the rune goes onto the item and the stone is
 * destroyed, which is what the runestone's own rules text describes.
 *
 * The system's rune table (RUNE_DATA) is module-private — there is no
 * CONFIG.PF2E.weaponPropertyRunes to check a slug against — and PF2e silently
 * prunes any property rune it does not recognise on the next data prep. So a
 * homebrew slug cannot be validated up front, and writing one blind would let
 * the player watch their rune appear and then vanish.
 *
 * Instead: write it, read it back, and keep it only if the system kept it.
 * That needs no private API and survives system updates.
 */

/**
 * The system's rune table keys are dromedary ("ghostTouch") while item slugs are
 * kebab ("ghost-touch"). Anything derived from an item has to be converted.
 */
function toDromedary(text) {
  return String(text ?? "").trim().split(/[-_\s]+/).filter(Boolean)
    .map((w, i) => i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join("");
}

/**
 * The rune an item carries. Accepts either a loaded runestone —
 * "Runestone (Ghost Touch)" — or a bare rune item straight off a shelf, since
 * PF2e ships all 86 property runes as equipment in their own right and a shop
 * may well sell those instead of wrapping them in stones.
 */
/**
 * Is this item *claiming* to be a rune?
 *
 * Matters for the homebrew fallback. A loaded runestone or a flagged item is
 * declaring itself, so if the system rejects its slug we record the rune as
 * text instead. A bare item makes no such claim — it has to be accepted by the
 * system to count, or a dropped Backpack would end up renaming a sword
 * "Longsword (Backpack)".
 */
export function declaresItselfARune(stone) {
  if (stone?.getFlag?.("dtd-pf2e", "rune") ?? stone?.flags?.["dtd-pf2e"]?.rune) return true;
  if (/^\s*Runestone\s*\(/i.test(stone?.name ?? "")) return true;
  return /<strong>\s*Rune\s*<\/strong>/i.test(String(stone?.system?.description?.value ?? ""));
}

export function runeSlugFromStone(stone) {
  const flagged = stone?.getFlag?.("dtd-pf2e", "rune") ?? stone?.flags?.["dtd-pf2e"]?.rune;
  if (flagged) return String(flagged);
  const loaded = /^\s*Runestone\s*\((.+)\)\s*$/i.exec(stone?.name ?? "");
  if (loaded) return toDromedary(loaded[1]);
  // A bare rune item: prefer its slug, which is already canonical kebab.
  const bare = stone?.system?.slug ?? stone?.name;
  return bare ? toDromedary(bare) : null;
}

const GRADE = { "": 1, greater: 2, major: 3, true: 4 };

/**
 * Fundamental runes are not property runes: potency and striking live in their
 * own fields, and potency is what grants property slots at all. A shop that
 * could not sell you a +1 would be a poor shop.
 * Returns { key: "potency"|"striking"|"resilient", value } or null.
 */
export function fundamentalFromStone(stone) {
  const wrapped = /^\s*Runestone\s*\((.+)\)\s*$/i.exec(stone?.name ?? "");
  const label = (wrapped ? wrapped[1] : String(stone?.name ?? "")).trim();
  if (!label) return null;

  // "+1 Weapon Potency" (runestone naming) and "Weapon Potency (+1)" (compendium).
  const potency = /^\+(\d+)\s+(?:weapon|armor|armour)\s+potency$/i.exec(label)
               ?? /^(?:weapon|armor|armour)\s+potency\s*\(\+(\d+)\)$/i.exec(label);
  if (potency) return { key: "potency", value: Number(potency[1]) };

  const graded = /^(greater|major|true)?\s*(striking|resilient)$/i.exec(label);
  if (graded) return { key: graded[2].toLowerCase(), value: GRADE[(graded[1] ?? "").toLowerCase()] ?? 1 };

  return null;
}

/** Raise a fundamental rune on the item. Never lowers an existing one. */
export async function applyFundamental(stone, target, fundamental) {
  const current = Number(target.system?.runes?.[fundamental.key] ?? 0);
  if (current >= fundamental.value) return false;
  await target.update({ [`system.runes.${fundamental.key}`]: fundamental.value });
  const qty = Number(stone.system?.quantity ?? 1);
  if (qty > 1) await stone.update({ "system.quantity": qty - 1 });
  else await stone.delete();
  return true;
}

/**
 * Everything that can be judged without touching the item. Returns
 * { ok: true, slug, held } or { ok: false, reason }.
 */
export function preflightRuneWork(stone, target, buyer) {
  const L = (k, d = {}) => game.i18n.format(`PF2E_CINEMATIC_MERCHANT.rune.${k}`, d);
  if (!stone || !target) return { ok: false, reason: L("needBoth") };
  if (!["weapon", "armor", "shield"].includes(target.type)) return { ok: false, reason: L("badTarget") };
  if (target.parent?.id !== buyer?.id) return { ok: false, reason: L("notYours", { name: target.name }) };
  if (stone.parent?.id !== buyer?.id) return { ok: false, reason: L("notYours", { name: stone.name }) };

  const fundamental = fundamentalFromStone(stone);
  if (fundamental) {
    const current = Number(target.system?.runes?.[fundamental.key] ?? 0);
    if (current >= fundamental.value) {
      return { ok: false, reason: L("alreadyFundamental", { key: fundamental.key, value: current }) };
    }
    return { ok: true, fundamental };
  }

  const slug = runeSlugFromStone(stone);
  if (!slug) return { ok: false, reason: L("noRune", { name: stone.name }) };

  const runes = target.system?.runes ?? {};
  const held = [...(runes.property ?? [])];
  if (held.includes(slug)) return { ok: false, reason: L("already", { slug }) };

  // Property rune slots come from potency: a +0 weapon can hold none at all.
  const capacity = Math.max(0, Number(runes.potency ?? 0));
  if (held.length >= capacity) {
    return { ok: false, reason: capacity === 0 ? L("noPotency") : L("noSlots", { capacity }) };
  }
  return { ok: true, slug, held };
}

/**
 * Etch the rune and destroy the stone. Returns true if the system kept the
 * rune; false (with the item restored) if it pruned it as unrecognised.
 */
async function consumeStone(stone) {
  const qty = Number(stone.system?.quantity ?? 1);
  if (qty > 1) await stone.update({ "system.quantity": qty - 1 });
  else await stone.delete();
}

/**
 * Do the job. Every rune renames the item; how it is carried depends on whether
 * the system recognises it.
 *
 * Returns { mechanical, recorded, effect, label } describing what happened:
 *   mechanical  the system accepted the slug and is running it
 *   recorded    the rune's text was copied onto the item instead
 *   effect      an Effect item was found and attached
 */
export async function etchRune(stone, target, slug, held, buyer) {
  const block = runeBlockFromStone(stone);
  const label = runeLabelFromStone(stone) ?? slug;
  const claims = declaresItselfARune(stone);

  // Try the real thing first, and see whether PF2e keeps it.
  await target.update({ "system.runes.property": [...held, slug] });
  const mechanical = (target.system?.runes?.property ?? []).includes(slug);
  if (!mechanical) await target.update({ "system.runes.property": held });

  // Rejected and never claimed to be a rune: this was just an item someone
  // dragged in. Change nothing and let the caller say so.
  if (!mechanical && !claims) return { rejected: true, label };

  let recorded = false;
  if (!mechanical && block) {
    await appendRuneText(target, block, label);
    recorded = true;
  }

  await renameForRune(target, label);

  let effect = null;
  const source = findRuneEffect(slug, label);
  if (source && buyer) {
    [effect] = await buyer.createEmbeddedDocuments("Item", [source.toObject()]);
  }

  await consumeStone(stone);
  return { mechanical, recorded, effect: !!effect, label };
}

/* ------------------------------------------------- recording what was etched --
 * Whatever the system does or does not understand, the weapon should say what
 * is on it. Renaming happens for every rune, genuine or homebrew, because a
 * player reading "Longsword (Wedging)" on their sheet is the point.
 *
 * Homebrew runes additionally get their text copied onto the weapon, since the
 * system will not carry them: PF2e prunes property runes it does not recognise,
 * and there is no rule element that can express "ignore 5 Hardness" anyway.
 */

/**
 * The rune's display label, taken from the stone's own name rather than its
 * description. "Runestone (Ghost Touch)" gives "Ghost Touch" — already
 * canonical, correctly capitalised, and present even on stones whose
 * description does not follow the usual layout.
 */
export function runeLabelFromStone(stone) {
  const m = /^\s*Runestone\s*\((.+)\)\s*$/i.exec(stone?.name ?? "");
  return m ? m[1].trim() : (stone?.name?.trim() || null);
}

/**
 * The rules block on a runestone, for copying onto the item.
 *
 * Anchored on the "Rune" heading rather than the last <hr>: stones with an
 * Activate or Frequency line carry a second rule between the heading and the
 * effect, so taking the final <hr> lands past the heading and finds nothing.
 * Everything from the <hr> before the heading to the end of the description is
 * the block, which keeps Activate, Frequency and Effect together.
 */
export function runeBlockFromStone(stone) {
  const html = String(stone?.system?.description?.value ?? "");
  const heading = html.search(/<strong>\s*Rune\s*<\/strong>/i);
  if (heading < 0) return html.trim() ? { html: html.trim() } : null;
  const before = html.lastIndexOf("<hr>", heading);
  const start = before >= 0 ? before + 4 : heading;
  const block = html.slice(start).trim();
  return block ? { html: block } : null;
}

/** "Longsword" -> "Longsword (Wedging)", once. */
export async function renameForRune(target, label) {
  if (!label) return;
  const name = String(target.name ?? "");
  if (name.toLowerCase().includes(label.toLowerCase())) return;
  await target.update({ name: `${name} (${label})` });
}

/** Copy a homebrew rune's text onto the item, so the sheet carries the rules. */
export async function appendRuneText(target, block, label) {
  const current = String(target.system?.description?.value ?? "");
  if (label && current.includes(`>${label}<`)) return;          // already recorded
  await target.update({
    "system.description.value": `${current}\n<hr>\n${block.html}`,
  });
}

/**
 * An Effect item for this rune, if the world has one — named "Effect: Rune
 * (Label)" or carrying flags.dtd-pf2e.rune. Lets the runes whose mechanics PF2e
 * *can* express carry real rule elements, while the rest stay as text.
 */
export function findRuneEffect(slug, label) {
  const want = String(slug ?? "").toLowerCase();
  const wantLabel = String(label ?? "").toLowerCase();
  return game.items?.find(i =>
    i.type === "effect" && (
      String(i.getFlag?.("dtd-pf2e", "rune") ?? "").toLowerCase() === want ||
      i.name.toLowerCase() === `effect: rune (${wantLabel})`
    )) ?? null;
}
