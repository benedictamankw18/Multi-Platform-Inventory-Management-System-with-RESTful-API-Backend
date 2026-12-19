import Constants from 'expo-constants';

export type AppUpdateResult = {
  ok: boolean;
  current: string;
  latest?: string;
  updateAvailable?: boolean;
  url?: string;
  notes?: string;
  checkedAt?: string;
  message: string;
};

const UPDATE_MANIFEST_URL =
  process.env.EXPO_PUBLIC_UPDATE_MANIFEST_URL ||
  'https://raw.githubusercontent.com/benedictamankw18/Multi-Platform-Inventory-Management-System-with-RESTful-API-Backend/main/update-manifest.json';

function compareSemver(a: string, b: string): number {
  const pa = String(a || '')
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '')
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export function getCurrentAppVersion(): string {
  const v =
    (Constants.expoConfig as { version?: string } | null | undefined)?.version ||
    (Constants.manifest2 as { extra?: { expoClient?: { version?: string } } } | null | undefined)?.extra?.expoClient?.version ||
    '1.0.0';
  return String(v);
}

export async function checkForAppUpdate(): Promise<AppUpdateResult> {
  const current = getCurrentAppVersion();
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(UPDATE_MANIFEST_URL, { signal: controller.signal });
    clearTimeout(timeout);
    if (!res.ok) {
      return { ok: false, current, message: `Update check failed (${res.status}).` };
    }
    const manifest = (await res.json()) as {
      mobile?: { version?: string; url?: string; notes?: string };
    };
    const entry = manifest?.mobile || {};
    const latest = String(entry.version || '').trim();
    const url = typeof entry.url === 'string' ? entry.url : '';
    const notes = typeof entry.notes === 'string' ? entry.notes : '';
    if (!latest) {
      return { ok: false, current, message: 'Update manifest is missing mobile version.' };
    }
    const updateAvailable = compareSemver(latest, current) > 0;
    return {
      ok: true,
      current,
      latest,
      updateAvailable,
      url,
      notes,
      checkedAt: new Date().toISOString(),
      message: updateAvailable ? 'Update available.' : 'You are up to date.',
    };
  } catch {
    return { ok: false, current, message: 'Unable to check for updates. Check your internet connection.' };
  }
}
