import { useState, type FormEvent } from "react";
import {
  loginWithUsername,
  registerWithProfile,
  type AuthUserSession,
  type GenderOption,
} from "../../services/auth/authService";

interface AuthScreenProps {
  onAuthenticated: (session: AuthUserSession) => void;
}

type AuthMode = "login" | "register";

const GENDER_OPTIONS: Array<{ value: GenderOption; label: string }> = [
  { value: "female", label: "Kadın" },
  { value: "male", label: "Erkek" },
  { value: "other", label: "Diğer" },
  { value: "prefer_not_to_say", label: "Belirtmek istemiyorum" },
];

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [gender, setGender] = useState<GenderOption>("prefer_not_to_say");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedUsername = username.trim();
    if (trimmedUsername.length < 3) {
      setError("Kullanıcı adı en az 3 karakter olmalı (sadece harf, rakam ve _).");
      return;
    }

    if (password.length < 6) {
      setError("Şifre en az 6 karakter olmalı.");
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const session =
        mode === "register"
          ? await registerWithProfile({
              username: trimmedUsername,
              password,
              firstName: firstName.trim(),
              lastName: lastName.trim() ,
              birthDate: birthDate || undefined,
              gender,
            })
          : await loginWithUsername(trimmedUsername, password);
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
        <div style={styles.banner}>
          <div style={styles.logoFrame}>
            <img
              src="/illustrations/logo.png"
              alt="Kerteriz"
              style={styles.logoImg}
            />
          </div>
          <p style={styles.subtitle}>
            {mode === "login"
              ? "Kullanıcı adın ve şifrenle günlüğüne gir"
              : "Profilini oluştur, yürüyüş kayıtların ve rotaların sunucuda saklansın"}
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
              ...(mode === "login" ? styles.activeLoginTab : {}),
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
              ...(mode === "register" ? styles.activeRegisterTab : {}),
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

          {mode === "register" && (
            <>
              <div style={styles.row2}>
                <label style={styles.label}>
                  İsim
                  <input
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="İsim"
                    autoComplete="given-name"
                    style={styles.input}
                  />
                </label>

                <label style={styles.label}>
                  Soyisim
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Soyisim"
                    autoComplete="family-name"
                    style={styles.input}
                  />
                </label>
              </div>

              <div style={styles.row2}>
                <label style={styles.label}>
                  Doğum Tarihi
                  <input
                    type="date"
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    autoComplete="bday"
                    style={styles.input}
                  />
                </label>

                <label style={styles.label}>
                  Cinsiyet
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as GenderOption)}
                    style={styles.input}
                  >
                    {GENDER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </>
          )}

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

          {error && (
            <div role="alert" style={styles.errorBox}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            style={{
              ...styles.submitBtn,
              ...(mode === "register" ? styles.registerBtn : styles.loginBtn),
              opacity: loading ? 0.7 : 1,
            }}
          >
            {loading
              ? "Bekleniyor..."
              : mode === "login"
                ? "Giriş Yap"
                : "Kayıt Ol ve Keşfet"}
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
    padding: "18px",
    background: "#F4EFE4",
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  card: {
    width: "100%",
    maxWidth: "430px",
    background: "#FFFDF9",
    color: "#241E1A",
    borderRadius: "20px",
    padding: "20px",
    border: "1px solid #D8CCB9",
    boxShadow: "0 14px 32px rgba(59, 36, 20, 0.12)",
  },
  banner: {
    background: "#3B2414",
    color: "#F4EFE4",
    borderRadius: "16px",
    padding: "16px",
    marginBottom: "16px",
    textAlign: "center",
  },
  logoFrame: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "8px 14px",
    borderRadius: "14px",
    background: "#FFFDF9",
    border: "1px solid #D8CCB9",
    marginBottom: "10px",
  },
  logoImg: {
    maxHeight: "64px",
    width: "auto",
    objectFit: "contain",
    display: "block",
  },
  subtitle: {
    margin: 0,
    fontSize: "13px",
    color: "#EADFD0",
    lineHeight: 1.45,
  },
  tabs: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "6px",
    marginBottom: "16px",
    background: "#FAF5ED",
    padding: "4px",
    borderRadius: "12px",
    border: "1px solid #D8CCB9",
  },
  tab: {
    padding: "9px 12px",
    border: "none",
    borderRadius: "9px",
    background: "transparent",
    color: "#6F6255",
    fontWeight: 700,
    cursor: "pointer",
  },
  activeLoginTab: {
    background: "#3B2414",
    color: "#FFFDF9",
  },
  activeRegisterTab: {
    background: "#7C8558",
    color: "#FFFDF9",
  },
  form: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  row2: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "10px",
  },
  label: {
    display: "flex",
    flexDirection: "column",
    gap: "5px",
    fontSize: "12px",
    fontWeight: 600,
    color: "#3B2414",
  },
  input: {
    padding: "10px 12px",
    borderRadius: "10px",
    border: "1px solid #D8CCB9",
    background: "#FFFFFF",
    color: "#241E1A",
    fontSize: "14px",
    outline: "none",
  },
  errorBox: {
    padding: "10px 12px",
    borderRadius: "10px",
    background: "rgba(227, 68, 68, 0.1)",
    border: "1px solid rgba(227, 68, 68, 0.45)",
    color: "#991B1B",
    fontSize: "13px",
    lineHeight: 1.4,
  },
  submitBtn: {
    marginTop: "4px",
    padding: "12px 14px",
    border: "none",
    borderRadius: "12px",
    color: "#FFFFFF",
    fontWeight: 700,
    fontSize: "14px",
    cursor: "pointer",
  },
  loginBtn: {
    background: "#3B2414",
  },
  registerBtn: {
    background: "#D88A38",
  },
};