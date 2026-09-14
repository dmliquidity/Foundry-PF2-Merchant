# Changelog

All notable changes are listed here. The version format follows [Semantic Versioning](https://semver.org/).

## [0.1.33] — Fix: party stash items were listed but could not be sold

Selling from the party stash did nothing. The row rendered, the price showed,
the Sell button clicked — and no sale happened, with no error.

Adding the stash to the sell list in 0.1.31 missed three lookups that still read
`viewer.items`, so every stash row resolved to no item at all: the Sell handler
fell through its `if (item)` guard, the quantity could not be clamped against
the real stack, and the line price never updated. All three now go through one
resolver that checks both inventories.

Also: the "sale proceeds" setting had quietly become dead code. Provenance always
decided the payee, so the checkbox in module settings did nothing whatever it was
set to. Payee selection now lives in one function, and the setting is real again —
on, the coin follows the goods; off, the seller is always paid, as before 0.1.28.

## [0.1.32] — Fix: selling to the party stash paid nobody

A player selling an item had the goods taken and the transaction logged, and
received no money:

    User lacks permission to create Item [...] in parent Actor [xxxPF2ExPARTYxxx]

PF2E currency is made of **items**, so paying an actor means creating an Item on
it. Players do not normally own the party actor, so once proceeds began going to
the party stash, the payment was a write players were not allowed to make. It
failed asynchronously, after the sale had already gone through, which is why the
log showed a completed sale with a net gain that never arrived.

The sale only runs directly when the user can write to **every actor it touches**
— the merchant, the payee, and whatever the item came out of — and otherwise goes
through the GM, the same route already used when a player lacks permission on the
merchant. Nothing is attempted that cannot be finished.

## [0.1.31] — The money follows the goods

Where sale proceeds go is now decided by **where the item came from**, which is
the rule a table already uses without being told it.

- Sell something out of your own pack and you are paid.
- Sell something out of the **party stash** and the party is paid.

The party stash is now listed in the sell window alongside your own inventory,
tagged so you can see which is which before you click Sell. Previously stash
items could not be sold at all, and the payee was whatever a setting said.

The private-sale checkbox stays as the one override, for keeping a sale to
yourself regardless of where the item came from. It is no longer load-bearing:
without touching it, the sensible thing happens.

## [0.1.30] — Private sales

A **Private sale** checkbox in the sell window. Ticked, the proceeds of that sale
go into the seller's own purse instead of the party stash — for the character who
found it, kept it quiet, and does not intend to mention it at the table.

Unticked is still the default, so the ordinary case remains "the party gets paid"
and going private is a deliberate act. It applies per sale, so a player can sell
the haul to the party and one thing to themselves in the same visit.

Honoured on the GM-proxied path too, so it works for players without permission
on the merchant.

## [0.1.29] — Fix: token shops only worked after a scene change

Double-clicking a merchant opened the loot sheet instead of the shop — but only
for tokens that were already on screen. Change scene and back, and the same
token worked. That intermittency was the whole clue.

A Token's `MouseInteractionManager` captures its callbacks when the token is
**drawn**, binding whatever `_onClickLeft2` sits on the prototype at that moment.
The override was installed at `ready`, which lands after the initial canvas
draw, so every token already on screen kept a reference to the original method.
Tokens drawn later picked up the patched one, which is why a redraw "fixed" it.

The override now installs at `setup`, before any token is drawn. Since the
merchant window does not exist that early, the click callback is handed over
separately at `ready` — the patch goes in first, the behaviour is wired in after.

## [0.1.28] — Sales pay the party, and a merchant can run out of money

Two rules the shop needed and did not have.

**Proceeds go to the party stash.** Selling paid whichever character happened to
be carrying the loot, which quietly made the shop a wealth-distribution
mechanism. Payment now goes to the party actor and the table divides it
themselves. Falls back to the seller where a world has no party actor — paying
nobody would lose the coin outright — and there is a world setting to turn it
off.

**A merchant cannot buy what it cannot pay for.** Selling deducted from the
merchant's purse without checking it, so a shop could be paid into overdraft for
a haul it could never afford. Purchases were already checked against the buyer's
coin; sales now check the merchant's. A stack that overruns the till sells in
part — as many as the merchant can cover, with a notification saying so — and a
broke merchant refuses outright rather than silently going to zero.

Both paths are covered: the direct one and the GM-proxied one players hit when
they lack permission on the merchant.

## [0.1.27] — Fix: double-click always opened the loot sheet

Token shops were unusable. Every double-click on a merchant token behaved as
though Alt were held down, so the GM got the loot sheet and never the shop.

The Alt check read `KeyboardManager.MODIFIER_KEYS.ALT` as a bare global. Where
that identifier does not exist the expression threw a ReferenceError, the
handler's own `try/catch` swallowed it, and the fall-through ran the original
sheet — the exact behaviour of the escape hatch it was trying to detect.

Two fixes, not one:

- The modifier key is now the string `"Alt"`, with no global lookup.
- The failure default is inverted. A detection error now costs the **escape
  hatch**, not the shop: the merchant opens and Alt simply stops working, which
  is the harmless half of the behaviour to lose.

## [0.1.26] — Token shops

A merchant can now be a **token** as well as a linked tile. Drag the Loot actor
onto the scene and double-click its token to open the shop.

The reason to want this is a thing a tile cannot do: a token draws its **name on
hover**. A street of shop portraits built from tiles is unreadable until you
click each one in turn; the same street built from tokens labels itself as the
cursor passes over it. Set the actor's prototype token to `displayName: 30`
(Hover) — or 50 (Always) — and give it the proprietor's portrait.

Both paths open the identical window, and a world can mix them freely. Only Loot
actors this module has configured are affected — a plain treasure chest keeps
its normal sheet.

- GMs hold **Alt** while double-clicking to reach the loot sheet and edit stock.
- Dropping a merchant token heals player ownership, exactly as linking a tile does.
- New world setting, *Token shops*, turns the behaviour off.

## [0.1.19] — Etching actually etches

Paying for rune work now does the work. The rune goes onto the weapon or armour
and the runestone is destroyed — which is what the runestone's own rules text
says happens: *"When a rune is transferred from the runestone to another object,
the runestone cracks and is destroyed."*

The rune is read from the stone: a `dtd-pf2e.rune` flag if one is set, otherwise
parsed from the name, so `Runestone (Wedging)` yields `wedging`.

Everything is checked **before** any coin changes hands, so a job that cannot be
done costs nothing:

- both slots filled, and the target is a weapon, armour or shield
- both items belong to the buyer — a shop cannot alter gear it was only shown
- the stone names a rune
- **that rune is registered with the system.** Homebrew runes live in Settings →
  PF2e → Homebrew Elements → Weapon Property Runes. An unregistered slug is
  refused by name rather than written to the item, which would otherwise leave a
  weapon carrying a rune nothing can resolve
- the rune is not already on the item, and potency leaves a free slot

Repairs and percentage-priced services are unaffected: they take payment and
leave the item alone, as before.

 — Hide services, and price them off what the customer brings

- **Services can be hidden from players.** A new eye toggle on each service row
  keeps it on the merchant but out of the players' list. That is how one shop
  offers the same thing on different terms — a free consultation while the party
  is in favour, the paid one waiting behind it if that changes — without
  retyping the service. Hidden rows show dimmed to the GM with a tag; players
  never receive them, the services tile hides itself when everything is hidden,
  and the buy path refuses a hidden service from a non-GM even via a stale row.
- **Services priced off the customer's own gear.** Each service now carries a
  pricing mode:
  - *Fixed price* — the original behaviour, unchanged.
  - *Percentage of the item* — one drop slot. Repair at 10% of what is being
    repaired.
  - *Rune work* — two drop slots, priced off the rune. Transfer or etch at a
    base fee plus a percentage of the rune's own price, with the target weapon
    or armour dropped alongside so both parties can see the job.

  The buyer drags the items onto the service in its detail window; the price and
  a plain-language sum appear as soon as the priced slot is filled, and Pay stays
  disabled until then. The transaction log and the receipt record what was
  brought in, so "Etch a Rune (Runestone (Wedging) + +1 Longsword)" is what shows
  up in the history rather than a bare service name.
- Percentages round up. GM fields for mode, percent and base fee are in the
  service editor.

## [0.1.17] — Fork housekeeping: source in git, manifest points here

No gameplay changes. This release exists so the published module and this
repository finally agree with each other.

- **The fork's code is in version control again.** Tags v0.1.11–v0.1.16 all
  pointed at the same upstream commit; the released code had been uploaded by
  hand and never committed. The five changed files were recovered from the
  v0.1.16 release asset — see the previous commit.
- **The manifest points at this fork.** `url`, `manifest`, `download`, `readme`,
  `changelog` and `bugs` all referenced the upstream repository, so installs
  tracked upstream and never received anything published here.
- **Updates work.** The v0.1.16 manifest pinned itself to
  `/releases/download/v0.1.16/module.json`, a frozen URL that could never report
  a newer version. Now `releases/latest/download/`.
- Added Deathtrap Dungeons alongside gooze in `authors`. The module id is
  unchanged, so existing merchant actors keep their flags.

### Previously released but never in this changelog

- **0.1.16** — faulty-goods use alarm
- **0.1.15** — faulty-goods flat check (fixed stacking)
- **0.1.14** — faulty-goods flat check
- **0.1.13** — faulty-goods flat check
- **0.1.12** — hidden-tile click fix: hidden tiles are no longer click targets
  for players, who could otherwise sweep a map to discover unrevealed shops

## [0.1.11] — Manifest install/update fix + Foundry v14

Fixes issue #2 ("Module JSON error").

- **Module installs and updates again.** The `pf2e` entry in `relationships.systems` declared `"type": "requires"`, but Foundry only accepts a package *type* there — `"world"`, `"system"` or `"module"`. The invalid value failed manifest validation and blocked installation and updates. Corrected to `"type": "system"`.
- **Verified for Foundry VTT v14.** Bumped `compatibility.verified` from `13` to `14`, so v14 no longer flags the module as untested. (`minimum` stays `13`, `maximum` stays `14`.)

## [0.1.10] — Per-character discounts actually work now

Fixes the two bugs from issue #1 ("Per Character Discounts buggy").

- **Discounts/surcharges now affect prices.** Until now the per-character discount was stored but never applied to anything — the price logic accepted a buyer but no caller ever passed one. A favored character now sees, is checked against, and is charged the discounted buy price (and gets a matching better/worse sell price), consistently across the item list, item details, compare view, daily offers, the cart, single-item buy, and the GM-relay path. Values stay clamped to −100 %…+100 %, so a discount can never make an item "unaffordable no matter how many coins you have."
- **Add / change / remove now persists.** Saving the per-character list used a recursive flag-merge (and, briefly, the deprecated `==` force-replace), so removed characters lingered and edited percentages reverted after Save. The map is now cleared and rewritten (delete-then-set), which is reliable on Foundry v13 and v14.

## [0.1.9] — Settings dialog scroll fix, take 2

The previous fix didn't take because Foundry V13's DialogV2 footer sits inside `.window-content` and the per-rule flex hierarchy needed `!important` to stick. New approach:

- `.window-content` now uses `overflow-y: auto` directly with `max-height: calc(90vh - 60px)`.
- Foundry's button footer (`footer.form-footer` / `footer.dialog-buttons` / inline `<footer>` inside `.window-content`) is forced to `position: sticky; bottom: 0` with a parchment background + gold top-border. Save and Cancel stay pinned at the bottom of the dialog while the rest of the form scrolls behind.

## [0.1.8] — Settings dialog stays scrollable

- Cap merchant Settings dialog at 90vh and let the inner form scroll instead of growing past the viewport. The Save / Cancel buttons now stay reachable even when the merchant has greeting sounds, rarity discounts, refused rarities, AND character discounts all configured at the same time.

## [0.1.7] — Refuse-to-buy-by-rarity

- New per-merchant setting: pick which item rarities the merchant **refuses to buy** from players. Default = accept everything; check Rare / Unique to make this merchant a common-goods-only dealer.
- In the Sell-to-Merchant dialog, refused-rarity items render grayed out with a red "refused" tag and a disabled "Refused" button instead of the usual "Sell" — players see why they can't unload it.
- Same check enforced on both the direct sell path and the GM-relay sell path in `gm-ops.js`, plus the drag-drop-onto-merchant flow. UI bypass can't sneak a sale through.

## [0.1.6] — Reset-filters button

- New "Reset filters" button in the merchant window's filter bar (left of the chevron toggle). One click clears search, rarity, level range, sort, affordable-only, wishlist-only, and every advanced dropdown (usage, group, bulk, magical). The current category stays selected so you don't get bumped back to "all items" — the rest is wiped.

## [0.1.5] — Category tiles back to plain palette

- Removed the circular halo / ring behind category icons (introduced in v0.1.2).
- Removed the per-category color tinting; back to the uniform red palette.
- Kept the on-hover glow — now radiates from the icon itself via `text-shadow` instead of a ring backdrop.

## [0.1.4] — Revert to original category icons

Reverts the icon swaps from v0.1.2 + v0.1.3 because the originals fit the room better:

- Ammunition: `fa-feather-pointed` → `fa-bolt-lightning`
- Container: `fa-box-archive` → `fa-suitcase`
- Armor: `fa-vest` → `fa-shirt`
- Equipment: `fa-cubes-stacked` → `fa-screwdriver-wrench`

The per-category color theming and the soft halo behind each icon from v0.1.2 are kept.

## [0.1.3] — More fantasy-themed category icons

- **Armor** now uses `fa-vest` (body-armor shape) instead of `fa-shirt` (which read as a modern T-shirt).
- **Equipment** now uses `fa-cubes-stacked` (a pile of crates / adventurer's gear) instead of `fa-screwdriver-wrench` (which read as a modern hardware-store toolkit).
- Same icon set is now applied consistently in the merchant window, the random-stock dialog, and the compendium import dialog (was out of sync between the three).

## [0.1.2] — Prettier category tiles

- Each category tile now has its own thematic color (gold for treasure, green for consumables, brown for armor and containers, steel-blue for shields, etc.) — instant visual recognition.
- Soft circular halo behind every icon with a per-category tint; hover ramps the glow and scales the icon, no more uniform red wall.
- Ammunition icon swapped from a lightning bolt (`fa-bolt-lightning`) to a feathered shaft (`fa-feather-pointed`) — less ambiguous when the same word means both electric and projectile.
- Container icon swapped from a modern suitcase to a chest archive (`fa-box-archive`) to fit the fantasy vibe.

## [0.1.1] — Display tweaks

- `formatCopper` collapses platinum into gold for display (`10 pp` → `100 gp`, `10 pp 5 gp` → `105 gp`). PF2e tables reckon in gp regardless of magnitude; pp is mostly a book-side shorthand. sp + cp keep their own denominations. Input fields that let GMs type prices in pp/gp/sp/cp are unaffected — only the rendered total changes.

## [0.1.0] — Initial public release

The first publicly available build of **PF2e Merchant**. Bundles everything below.

### Shop window
- Click-a-tile shop launch via Tile HUD's Link Merchant button.
- Per-tile rectangular click area editor (visual drag handles) — only the visible character triggers the shop.
- Optional alpha-channel hit mask (Monk's-ATT-style) for PNG/WEBP tiles with transparency.
- Cinematic parchment frame: draggable header, bottom-right resize grip, popout into a separate OS-level browser window.
- Container-query responsive layout adapts the inner layout to the frame width — not just the viewport — so resize, popout and side-panel use all work.
- Body scrolls on short viewports while the header (close button + ornaments) stays pinned.

### Merchant management
- Bulk import from any Item compendium with rich filters (search, rarity, level, pack, usage, group, bulk, magical, traits, max-price) and per-item quantity ranges with apply-to-all.
- Weighted random stock generator (category chips + rarity weights + level range + count + min/max qty) with loading overlay, progress bar and auto-pick for PF2E ChoiceSet prompts that pop up during creation.
- Per-merchant settings: greeting sounds (multiple, played at random on open), markup multiplier, buy-back rate, per-rarity discounts, per-character discounts via dropdown.
- GM portrait mirror toggle saved on the actor.
- Per-merchant daily offers with discount badges, jump-to-row from the under-portrait card list.

### Player experience
- Categories grid → filtered items list with collapsible advanced filters.
- "You already own this" badge using compendium-source / name+type identity matching.
- Cart with typeable quantity inputs, atomic checkout, total stays right-aligned so the +/- buttons don't jump.
- Wishlist + 2/3-item compare modal.
- Per-character vault (private stash).
- Service tab with dedicated SRD-preset browser dialog (search, subcategory chips, multi-select).

### History & accounting
- Per-merchant transaction log persisted to actor flags.
- GM-only history dialog with totals, search, buy/sell filter, character + relative timestamp, item icons.
- Player buys via GM-relay (no merchant ownership) are logged server-side, cart checkouts are batched in a single update so nothing races.

### Localization
- English + German strings.

### Compatibility
- Foundry VTT v13 (verified) and v14.
- Pathfinder 2e system (v6.0.0+).
- Optional integration with Foundry's FilePicker for audio + icon selection.
