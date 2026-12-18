import fs from "fs";

const css = `:root {
  --bg-canvas: #f5efe6;
  --bg-surface: #fffdf9;
  --bg-pink-tint: #f8e5ea;
  --border-warm: #e5d8c8;
  --text-primary: #24211e;
  --text-muted: #6f675f;
  --brand-blue: #3287e8;
  --brand-pink: #e66baf;
  --brand-red: #e34444;
}
.kerteriz-shell { max-width: 1220px; margin: 0 auto; padding: 20px; background: var(--bg-canvas); color: var(--text-primary); min-height: 100vh; font-family: system-ui, -apple-system, sans-serif; }
.kerteriz-topbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px; background: var(--bg-surface); border: 1px solid var(--border-warm); border-radius: 16px; padding: 12px 18px; margin-bottom: 18px; }
.kerteriz-brand { display: flex; align-items: center; gap: 10px; }
.kerteriz-brand-title { margin: 0; font-size: 24px; font-weight: 700; }
.kerteriz-nav { display: flex; flex-wrap: wrap; gap: 18px; font-size: 14px; color: var(--text-muted); }
.kerteriz-nav a { color: inherit; text-decoration: none; font-weight: 500; }
.kerteriz-user-box { display: flex; align-items: center; gap: 10px; }
.kerteriz-user-pill { background: #f3ece2; font-size: 13px; font-weight: 600; padding: 6px 12px; border-radius: 999px; }
.kerteriz-main-grid { display: grid; grid-template-columns: 350px minmax(0, 1fr); gap: 18px; align-items: start; margin-bottom: 18px; }
@media (max-width: 960px) { .kerteriz-main-grid { grid-template-columns: 1fr; } }
.kerteriz-left-col, .kerteriz-right-col { display: grid; gap: 16px; }
.kerteriz-hero-card, .kerteriz-panel, .kerteriz-map-card { background: var(--bg-surface); border: 1px solid var(--border-warm); border-radius: 16px; padding: 14px; }
.kerteriz-hero-frame { background: var(--bg-pink-tint); border-radius: 12px; padding: 12px; margin-bottom: 12px; display: flex; justify-content: center; }
.kerteriz-hero-img { width: 100%; max-height: 235px; object-fit: contain; border-radius: 10px; pointer-events: none; }
.kerteriz-kpi-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.kerteriz-kpi-card { background: var(--bg-surface); border: 1px solid var(--border-warm); border-radius: 14px; padding: 14px; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.kerteriz-kpi-icon { width: 40px; height: 40px; object-fit: contain; border-radius: 10px; background: #f8f2e9; padding: 4px; pointer-events: none; }
.kerteriz-action-bar, .kerteriz-action-group { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.kerteriz-btn { padding: 10px 16px; border-radius: 10px; font-size: 14px; font-weight: 600; cursor: pointer; border: 1px solid var(--border-warm); background: var(--bg-surface); color: var(--text-primary); }
.kerteriz-btn-primary { background: var(--brand-blue); border-color: var(--brand-blue); color: #fff; }
.kerteriz-btn-danger { background: var(--brand-red); border-color: var(--brand-red); color: #fff; }
.kerteriz-bottom-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; align-items: start; }
@media (max-width: 960px) { .kerteriz-bottom-grid { grid-template-columns: 1fr; } }
.kerteriz-road-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.kerteriz-road-chip { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 12px; border: 1px solid var(--border-warm); background: #fbf7f1; cursor: pointer; }
.kerteriz-badge-img { width: 32px; height: 32px; object-fit: contain; border-radius: 8px; pointer-events: none; }
.kerteriz-freq-badge { color: #fff; font-size: 12px; font-weight: 700; padding: 4px 9px; border-radius: 8px; white-space: nowrap; }
`;

fs.writeFileSync("src/styles/kerteriz-theme.css", css, "utf8");
console.log("kerteriz-theme.css yazildi.");