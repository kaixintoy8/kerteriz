import { useState, type FormEvent } from "react";
import {
  loginWithUsername,
  registerWithUsername,
  type AuthUserSession,
} from "../../services/auth/authService";

interface AuthScreenProps {
  onAuthenticated: (session: AuthUserSession) => void;
}

type AuthMode = "login" | "register";

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const session =
        mode === "register"
          ? await registerWithUsername(username, password)
          : await loginWithUsername(username, password);
      onAuthenticated(session);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "İşlem sırasında bir hata oluştu.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={styles.backdrop}>
      <div style={styles.card}>
        <div style={styles.header}>
          <h1 style={styles.title}>Kerteriz</h1>
          <p style={styles.subtitle}>
            {mode === "login"
              ? "Kullanıcı adın ve şifrenle giriş yap"
              : "Hesap oluştur, yürüyüş kayıtların ve rotaların sunucuda saklansın"}
          </p>
        </div>

        <div style={styles.tabs}>
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            style={{
              ...styles.tab,
              ...(mode === "login" ? styles.activeTab : {}),
            }}
          >
            Giriş Yap
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError(null);
            }}
            style={{
              ...styles.tab,
              ...(mode === "register" ? styles.activeTab : {}),
            }}
          >
            Kayıt Ol
          </button>
        </div>

        <form onSubmit={handleSubmit} style={styles.form}>
          <label style={styles.label}>
            Kullanıcı Adı
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="ör. begum_yuruyus"
              autoComplete="username"
              required
              style={styles.input}
            />
          </label>

          <label style={styles.label}>
            Şifre
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="En az 6 karakter"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              required
              style={styles.input}
            />
          </label>

          {error && <div style={styles.errorBox}>{error}</div>}

          <button type="submit" disabled={loading} style={styles.submitBtn}>
            {loading
              ? "Bekleniyor..."
              : mode === "login"
                ? "Giriş Yap"
                : "Kayıt Ol ve Kaydet"}
          </button>
        </form>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  backdrop: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "16px",
    background: "#0f172a",
    fontFamily: "system-ui, -apple-system, sans-serif",
  },
  card: {
    width: "100%",
    maxWidth: "380px",
    background: "#1e293b",
    color: "#f8fafc",
    borderRadius: "16px",
    padding: "24px",
    boxShadow: "0 20px 40px rgba(0, 0, 0, 0.35)",
  },
  header: {
    marginBottom: "18px",
  },
  title: {
    margin: "0 0 6px",
    fontSize: "24px",
    fontWeight: 700,
  },
  subtitle: {
    margin: 0,
    fontSize: "13px",
    color: "#94a3b8",
    lineHeight: 1.45,
  },
  tabs: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "8px",
    marginBottom: "18px",
    background: "#0f172a",
    padding: "4px",
    borderRadius: "10px",
  },
  tab: {
    padding: "8px 12px",
    border: "none",
    borderRadius: "8px",
    background: "transparent",
    color: "#94a3b8",
    fontWeight: 600,
    cursor: "pointer",
  },
  activeTab: {
    background: "#2563eb",
    color: "#ffffff",
  },
  form: {
    display: "flex",
    flexDirection: "column",
    gap: "14px",
  },
  label: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    fontSize: "13px",
    color: "#cbd5e1",
  },
  input: {
    padding: "10px 12px",
    borderRadius: "8px",
    border: "1px solid #334155",
    background: "#0f172a",
    color: "#f8fafc",
    fontSize: "14px",
    outline: "none",
  },
  errorBox: {
    padding: "10px 12px",
    borderRadius: "8px",
    background: "rgba(239, 68, 68, 0.16)",
    border: "1px solid rgba(239, 68, 68, 0.45)",
    color: "#fca5a5",
    fontSize: "13px",
    lineHeight: 1.4,
  },
  submitBtn: {
    marginTop: "4px",
    padding: "11px 14px",
    border: "none",
    borderRadius: "10px",
    background: "#16a34a",
    color: "#ffffff",
    fontWeight: 600,
    fontSize: "14px",
    cursor: "pointer",
  },
};