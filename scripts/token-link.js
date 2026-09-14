import {
  MODULE_ID,
  ensureMerchantOwnership,
} from "./merchant-store.js";

/**
 * Token-based shops.
 *
 * The tile path (tile-link.js) is deliberate and pretty, but a tile carries no
 * name: Foundry will not draw a label for it and will not show one on hover, so
 * a wall of shop portraits is unreadable until you click each one. A Token does
 * both for free — `displayName` puts the shop's name under it on hover, and the
 * GM can drag it around like any other placeable.
 *
 * So: let a merchant Loot actor simply be dragged onto the scene, and make
 * double-clicking its token open the shop instead of the loot sheet.
 *
 * This does not replace tile shops. Both paths call the same callback, and a
 * world can mix them freely.
 */

export const SETTING_TOKEN_SHOPS = "tokenShops";

// Set at ready, once the merchant window exists. The prototype patch has to go
// in at setup — before any token is drawn — so the two are deliberately split.
let _onTokenClick = null;

/** @param {(actor: Actor, token: Token) => void} cb */
export function setTokenClickHandler(cb) {
  _onTokenClick = cb;
}

/**
 * A merchant is a Loot actor the module has configured — markup, sell rate or
 * services. A plain loot pile (a treasure chest, a corpse) has none of those and
 * must keep its normal sheet.
 */
export function isMerchantActor(actor) {
  if (actor?.type !== "loot") return false;
  const flags = actor.flags?.[MODULE_ID];
  if (!flags) return false;
  return flags.services !== undefined
      || flags.markup !== undefined
      || flags.sellRate !== undefined;
}

export function registerTokenSettings() {
  game.settings.register(MODULE_ID, SETTING_TOKEN_SHOPS, {
    // Keys, not localized strings: registerTokenSettings runs on init, before
    // the translation files are loaded.
    name: "PF2E_CINEMATIC_MERCHANT.settings.tokenShops",
    hint: "PF2E_CINEMATIC_MERCHANT.settings.tokenShopsHint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
  });
}

function tokenShopsEnabled() {
  try {
    return game.settings.get(MODULE_ID, SETTING_TOKEN_SHOPS) !== false;
  } catch {
    return true; // setting not registered yet — default to on
  }
}

/**
 * Install the double-click override.
 *
 * MUST run at `setup`, not `ready`. A Token's MouseInteractionManager captures
 * its callbacks when the token is DRAWN, binding whatever `_onClickLeft2` was on
 * the prototype at that moment. Patching at `ready` lands after the initial
 * canvas draw, so every token already on screen keeps a reference to the
 * original method and opens the loot sheet — while any token drawn afterwards
 * (say, after a scene change) works fine. That intermittency is the tell.
 */
export function registerTokenHooks() {
  const cls = CONFIG.Token?.objectClass;
  if (!cls?.prototype?._onClickLeft2) {
    console.warn(`${MODULE_ID} | Token#_onClickLeft2 missing, token shops disabled`);
    return;
  }

  const original = cls.prototype._onClickLeft2;
  cls.prototype._onClickLeft2 = function (event) {
    let merchant = false;
    try {
      merchant = tokenShopsEnabled() && isMerchantActor(this.actor);
    } catch (err) {
      console.warn(`${MODULE_ID} | merchant check failed:`, err);
    }
    if (!merchant) return original.apply(this, arguments);

    // GM escape hatch: hold Alt to reach the real loot sheet and edit the shelf.
    //
    // Detected defensively and defaulting to FALSE. An earlier version read
    // KeyboardManager.MODIFIER_KEYS.ALT as a bare global; where that identifier
    // does not exist the whole expression threw, the catch swallowed it, and
    // every double-click fell through to the loot sheet — indistinguishable from
    // holding Alt permanently. A failure here must cost the escape hatch, never
    // the shop, so the string key is used directly and errors mean "not held".
    let alt = false;
    try {
      alt = !!(event?.altKey
        ?? event?.nativeEvent?.altKey
        ?? game.keyboard?.isModifierActive?.("Alt")
        ?? false);
    } catch (err) {
      console.warn(`${MODULE_ID} | alt detection failed, treating as not held:`, err);
    }
    if (game.user.isGM && alt) return original.apply(this, arguments);

    if (typeof _onTokenClick === "function") _onTokenClick(this.actor, this);
  };

  // Players can only buy and sell if they own the loot actor. The tile flow
  // heals this when a tile is linked; dropping a token is the equivalent moment.
  Hooks.on("createToken", async (tokenDoc) => {
    if (!game.user.isGM) return;
    try {
      const actor = tokenDoc?.actor;
      if (isMerchantActor(actor)) await ensureMerchantOwnership(actor);
    } catch (err) {
      console.warn(`${MODULE_ID} | could not heal ownership for dropped merchant:`, err);
    }
  });
}
