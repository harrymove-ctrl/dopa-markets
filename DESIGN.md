# Dopa Design System (`DESIGN.md`)

All Dopa routes (`/login`, `/org/$orgId/home`, `/org/$orgId/markets`, `/org/$orgId/staff`, `/updates`) inherit `@agenteschat/ui` components, `packages/ui/src/styles.css`, and `apps/web/src/styles/` directly from the canonical `experiments/zen-poc` stack.

## 1. Visual Signature & Primitives

1. **Pixel Sky & Organic Motion**: Atmospheric `PixelSky` backdrops, breathing boot/agent transitions, and live sprite reactions via `AgentAvatar` (`thinking`, `writing`, `waiting`, `idle`).
2. **Dithered 32x32 Pixel Portraits**: Crisp deterministic team portraits rendered via `#px=1...` recipes on `PersonPortrait` canvas tiles alongside capsule chips (`Chip`, `CountChip`).
3. **Calm Surface Hierarchy**: Semantic tokens (`--bg`, `--raised`, `--sunken`, `--line`, `--ink`, `--muted`, `--faint`, `--ok`, `--bad`, `--accent`, `--radius-section`) enforce Light and Dark mode parity with zero custom icon slop.
4. **Markets Page Alignment**: [DopaMarketsPage.tsx](apps/web/src/pages/DopaMarketsPage.tsx) mirrors [AiStaffPage.tsx](apps/web/src/pages/AiStaffPage.tsx) using `PageHeader`, segmented `Tabs`, `FactStrip`, `Card`, `StepTrack`, `Meter`, `ListRow`, and `Alert`.
