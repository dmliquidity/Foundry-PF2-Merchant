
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

