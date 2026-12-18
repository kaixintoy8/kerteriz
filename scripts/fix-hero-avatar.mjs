import fs from "fs";

const appPath = "src/App.tsx";
let code = fs.readFileSync(appPath, "utf8");

const startToken = '<section className="kerteriz-hero-card">';
const endToken = '</section>';
const startIdx = code.indexOf(startToken);

if (startIdx === -1) {
  throw new Error("kerteriz-hero-card bulunamadi.");
}

const afterStart = startIdx + startToken.length;
const endIdx = code.indexOf(endToken, afterStart);
if (endIdx === -1) {
  throw new Error("kerteriz-hero-card kapanisi bulunamadi.");
}

const nextHero = `<section className="kerteriz-hero-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text-muted)" }}>Karakter Seçimi:</span>
              <div style={{ display: "flex", gap: 6 }}>
                {(["woman_1", "woman_2", "man_1", "man_2"] as const).map((av) => (
                  <button
                    key={av}
                    type="button"
                    onClick={() => setSelectedAvatar(av)}
                    className={\`avatar-select-btn \${selectedAvatar === av ? "active" : ""}\`}
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: "50%",
                      padding: 2,
                      border: selectedAvatar === av ? "2px solid var(--brand-blue)" : "1px solid var(--border-warm)",
                      background: selectedAvatar === av ? "var(--bg-pink-tint)" : "#fff",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      overflow: "hidden",
                      transition: "all 0.15s ease"
                    }}
                  >
                    <img
                      src={avatarMap[av]}
                      alt={av}
                      style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "50%" }}
                    />
                  </button>
                ))}
              </div>
            </div>

            <div className="kerteriz-hero-frame" style={{
              backgroundImage: "url('/illustrations/background_trail.png')",
              backgroundSize: "cover",
              backgroundPosition: "center",
              height: 250,
              borderRadius: 14,
              border: "1px solid var(--border-warm)",
              position: "relative",
              overflow: "hidden",
              display: "flex",
              justifyContent: "center",
              alignItems: "flex-end",
              paddingBottom: 6
            }}>
              <img
                src={avatarMap[selectedAvatar]}
                alt="Keşif Karakteri"
                className="kerteriz-hero-img"
                style={{
                  height: "85%",
                  maxWidth: "95%",
                  objectFit: "contain",
                  zIndex: 2,
                  filter: "drop-shadow(0px 4px 8px rgba(36, 33, 30, 0.18))",
                  pointerEvents: "none"
                }}
              />
            </div>

            <h2 style={{ margin: "10px 0 0", fontSize: 18, fontWeight: 700 }}>
              Keşfetmeye Hazır mısın?
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--text-muted)" }}>
              {statusMessage}
            </p>
          </section>`;

code = code.slice(0, startIdx) + nextHero + code.slice(endIdx + endToken.length);
fs.writeFileSync(appPath, code, "utf8");
console.log("Hero karti guncellendi.");