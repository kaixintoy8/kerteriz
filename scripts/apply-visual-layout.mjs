import fs from "fs";

const css = `:root {
  --bg-canvas: #F4EFE4;
  --bg-surface: #FFFDF9;
  --bg-dark-header: #3B2414;
  --bg-card-soft: #FAF5ED;
  --bg-pink-tint: #F8E5EA;
  --border-warm: #D8CCB9;
  --border-dark: #3B2414;
  --text-primary: #241E1A;
  --text-muted: #6F6255;
  --brand-terracotta: #D88A38;
  --brand-terracotta-hover: #BE752A;
  --brand-olive: #7C8558;
  --brand-blue: #3287E8;
  --brand-pink: #E66BAF;
  --brand-red: #E34444;
}

.kerteriz-shell {
  max-width: 1240px;
  margin: 0 auto;
  padding: 20px;
  background: var(--bg-canvas);
  color: var(--text-primary);
  min-height: 100vh;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}

.kerteriz-topbar {
  background: var(--bg-dark-header);
  color: var(--bg-canvas);
  border: 1px solid var(--border-dark);
  border-radius: 18px;
  padding: 12px 18px;
  margin-bottom: 18px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  box-shadow: 0 8px 20px rgba(59, 36, 20, 0.16);
}

.kerteriz-brand {
  display: flex;
  align-items: center;
  gap: 12px;
}

.kerteriz-logo-frame {
  padding: 4px 10px;
  border-radius: 12px;
  background: var(--bg-surface);
  border: 1px solid var(--border-warm);
  display: flex;
  align-items: center;
  justify-content: center;
}

.kerteriz-logo-img {
  height: 46px;
  width: auto;
  object-fit: contain;
  display: block;
  pointer-events: none;
}

.kerteriz-nav-inline {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(255, 253, 249, 0.12);
  border: 1px solid rgba(244, 239, 228, 0.22);
  flex-wrap: wrap;
}

.kerteriz-nav-inline a {
  padding: 6px 12px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  color: var(--bg-canvas);
  text-decoration: none;
}

.kerteriz-nav-inline a:hover {
  background: var(--brand-terracotta);
  color: #FFFFFF;
}

.kerteriz-user-box {
  display: flex;
  align-items: center;
  gap: 10px;
}

.kerteriz-user-pill {
  background: rgba(244, 239, 228, 0.16);
  color: #FFFDF9;
  font-size: 13px;
  font-weight: 600;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid rgba(244, 239, 228, 0.25);
}

.kerteriz-main-grid {
  display: grid;
  grid-template-columns: 330px minmax(0, 1fr);
  gap: 18px;
  align-items: start;
  margin-bottom: 18px;
}

.kerteriz-left-col,
.kerteriz-right-col {
  display: grid;
  gap: 14px;
}

.kerteriz-hero-card,
.kerteriz-panel,
.kerteriz-map-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-warm);
  border-radius: 18px;
  padding: 16px;
  box-shadow: 0 4px 14px rgba(36, 30, 26, 0.05);
}

.kerteriz-hero-frame {
  height: 220px;
  border-radius: 14px;
  border: 2px solid var(--bg-pink-tint);
  overflow: hidden;
  display: flex;
  justify-content: center;
  align-items: flex-end;
  padding-bottom: 6px;
  margin-bottom: 12px;
  background-size: cover;
  background-position: center;
}

.kerteriz-hero-img {
  max-height: 205px;
  width: auto;
  object-fit: contain;
  pointer-events: none;
  display: block;
}

.kerteriz-kpi-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.kerteriz-kpi-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-warm);
  border-radius: 14px;
  padding: 13px 14px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.kerteriz-action-bar {
  background: var(--bg-surface);
  border: 1px solid var(--border-warm);
  border-radius: 16px;
  padding: 12px 14px;
}

.kerteriz-action-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.kerteriz-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 9px 14px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid var(--border-warm);
  background: var(--bg-surface);
  color: var(--text-primary);
}

.kerteriz-btn-start {
  background: var(--brand-olive);
  border-color: var(--brand-olive);
  color: #FFFFFF;
}

.kerteriz-btn-pause {
  background: var(--bg-card-soft);
  border-color: var(--border-warm);
  color: var(--text-primary);
}

.kerteriz-btn-finish {
  background: var(--brand-terracotta);
  border-color: var(--brand-terracotta);
  color: #FFFFFF;
}

.kerteriz-btn-sync {
  background: var(--brand-blue);
  border-color: var(--brand-blue);
  color: #FFFFFF;
}

.kerteriz-bottom-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
  align-items: start;
}

.kerteriz-badge-img {
  width: 28px;
  height: 28px;
  object-fit: contain;
  border-radius: 8px;
  pointer-events: none;
  flex-shrink: 0;
}

@media (max-width: 980px) {
  .kerteriz-main-grid,
  .kerteriz-bottom-grid {
    grid-template-columns: 1fr;
  }
}
`;

fs.writeFileSync("src/styles/kerteriz-theme.css", css, "utf8");

let app = fs.readFileSync("src/App.tsx", "utf8");

if (!app.includes('./styles/kerteriz-theme.css')) {
  app = app.replace(
    /import \{ AuthScreen \} from "[^"]+";/,
    'import "./styles/kerteriz-theme.css";\nimport { AuthScreen } from "./presentation/components/AuthScreen";'
  );
}

// Sol/Sag yurume butonlari varsa kaldir
app = app.replace(
  /<button[^>]*onClick=\{\(\)\s*=>\s*handleWalkDirection\("(?:left|right)"\)\}[^>]*>[\s\S]*?<\/button>\s*/g,
  ""
);

// Header ve ana layout siniflarini guncelle
app = app.replace(
  /<header[^>]*style=\{\{[\s\S]*?\}\}>/,
  '<header id="top-status" className="kerteriz-topbar">'
);

fs.writeFileSync("src/App.tsx", app, "utf8");
console.log("Tema ve yerlesim guncellendi.");