const SESSION_STORAGE_KEY = "kerteriz_auth_session_v1";

export type GenderOption = "female" | "male" | "other" | "prefer_not_to_say";

export interface AuthUserSession {
  userId: string;
  username: string;
  firstName: string;
  lastName: string;
  birthDate?: string;
  gender?: GenderOption;
  token?: string;
}

export interface RegisterPayload {
  username: string;
  password: string;
  firstName: string;
  lastName: string;
  birthDate?: string;
  gender?: GenderOption;
}

interface AuthApiResponse {
  ok?: boolean;
  userId?: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  birthDate?: string;
  gender?: GenderOption;
  token?: string;
  message?: string;
  error?: {
    message?: string;
  };
}

export function normalizeUsername(rawUsername: string): string {
  return rawUsername
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "");
}

function getApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (!raw) {
    throw new Error("VITE_API_BASE_URL tanımlı değil. Lütfen .env dosyasını kontrol edin.");
  }
  return raw.replace(/\/+$/, "");
}

function persistSession(session: AuthUserSession | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Depolama erişim hatalarını yoksay
  }
}

export function getStoredAuthSession(): AuthUserSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthUserSession>;
    if (!parsed.userId || !parsed.username) return null;
    return {
      userId: parsed.userId,
      username: parsed.username,
      firstName: parsed.firstName ?? "",
      lastName: parsed.lastName ?? "",
      birthDate: parsed.birthDate,
      gender: parsed.gender,
      token: parsed.token,
    };
  } catch {
    return null;
  }
}

async function postAuthRequest(
  path: "/api/auth/register" | "/api/auth/login",
  payload: Record<string, unknown>
): Promise<AuthUserSession> {
  const baseUrl = getApiBaseUrl();
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => ({}))) as AuthApiResponse;
  const errorMessage =
    data.message ??
    data.error?.message ??
    (path === "/api/auth/register"
      ? "Kayıt işlemi tamamlanamadı."
      : "Giriş işlemi tamamlanamadı.");

  if (!response.ok || data.ok === false) {
    throw new Error(errorMessage);
  }

  const fallbackUsername =
    typeof payload.username === "string" ? payload.username : "";
  const resolvedUsername = normalizeUsername(data.username ?? fallbackUsername);
  const resolvedUserId = data.userId?.trim() || resolvedUsername;

  const session: AuthUserSession = {
    userId: resolvedUserId,
    username: resolvedUsername,
    firstName:
      data.firstName ??
      (typeof payload.firstName === "string" ? payload.firstName : ""),
    lastName:
      data.lastName ??
      (typeof payload.lastName === "string" ? payload.lastName : ""),
    birthDate:
      data.birthDate ??
      (typeof payload.birthDate === "string" ? payload.birthDate : undefined),
    gender:
      data.gender ??
      (typeof payload.gender === "string"
        ? (payload.gender as GenderOption)
        : undefined),
    token: data.token,
  };

  persistSession(session);
  return session;
}

export async function registerWithProfile(
  payload: RegisterPayload
): Promise<AuthUserSession> {
  const username = normalizeUsername(payload.username);
  const firstName = payload.firstName.trim();
  const lastName = payload.lastName.trim();

  if (username.length < 3) {
    throw new Error("Kullanıcı adı en az 3 karakter olmalı (sadece harf, rakam ve _).");
  }
  if (payload.password.length < 6) {
    throw new Error("Şifre en az 6 karakter olmalı.");
  }
  if (!firstName || !lastName) {
    throw new Error("İsim ve soyisim zorunludur.");
  }

  return postAuthRequest("/api/auth/register", {
    username,
    password: payload.password,
    firstName,
    lastName,
    birthDate: payload.birthDate?.trim() || undefined,
    gender: payload.gender,
  });
}

export async function registerWithUsername(
  rawUsername: string,
  password: string
): Promise<AuthUserSession> {
  return registerWithProfile({
    username: rawUsername,
    password,
    firstName: "",
    lastName: "",
  });
}

export async function loginWithUsername(
  rawUsername: string,
  password: string
): Promise<AuthUserSession> {
  const username = normalizeUsername(rawUsername);
  if (!username || !password) {
    throw new Error("Kullanıcı adı ve şifre zorunludur.");
  }

  return postAuthRequest("/api/auth/login", { username, password });
}

export async function logoutUser(): Promise<void> {
  const current = getStoredAuthSession();
  persistSession(null);

  const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (!rawBaseUrl) return;

  try {
    await fetch(`${rawBaseUrl.replace(/\/+$/, "")}/api/auth/logout`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(current?.token ? { Authorization: `Bearer ${current.token}` } : {}),
      },
    });
  } catch {
    // Yerel oturum temizlendi; ağ hatası çıkış akışını engellemesin
  }
}