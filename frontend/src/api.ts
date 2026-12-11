const BASE = import.meta.env.VITE_API_URL || "/api";

export const token = () => localStorage.getItem("smartseat_token");

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(BASE + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token() ? { Authorization: "Bearer " + token() } : {}),
      ...options.headers,
    },
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Request failed");
  return data;
}
