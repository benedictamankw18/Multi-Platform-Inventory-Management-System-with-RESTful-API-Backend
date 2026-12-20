import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { Linking, Platform } from 'react-native';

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
    '1.0.1';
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

export async function checkAndApplyOtaUpdate(): Promise<{ checked: boolean; updated: boolean; message: string }> {
  try {
    if (__DEV__ || !Updates.isEnabled) {
      return { checked: false, updated: false, message: 'OTA updates are disabled in development.' };
    }
    const result = await Updates.checkForUpdateAsync();
    if (!result.isAvailable) {
      return { checked: true, updated: false, message: 'No OTA update available.' };
    }
    await Updates.fetchUpdateAsync();
    await Updates.reloadAsync();
    return { checked: true, updated: true, message: 'OTA update applied.' };
  } catch (e: any) {
    return { checked: false, updated: false, message: e?.message || 'OTA update failed.' };
  }
}

export async function downloadAndInstallApk(url: string, onProgress?: (percent: number) => void): Promise<{ ok: boolean; message: string }> {
  if (!url) return { ok: false, message: 'No download URL provided.' };

  if (Platform.OS !== 'android') {
    await Linking.openURL(url);
    return { ok: true, message: 'Opened download URL.' };
  }

  try {
    const fileUri = `${FileSystem.cacheDirectory}inventory-manager-update.apk`;
    const downloadResumable = FileSystem.createDownloadResumable(
      url,
      fileUri,
      {},
      (progress) => {
        const total = progress.totalBytesExpectedToWrite || 0;
        if (total > 0 && onProgress) {
          onProgress(Math.round((progress.totalBytesWritten / total) * 100));
        }
      },
    );

    const result = await downloadResumable.downloadAsync();
    const uri = result?.uri || fileUri;

    // Convert to content URI for the package installer.
    const contentUri = await FileSystem.getContentUriAsync(uri);
    await IntentLauncher.startActivityAsync('android.intent.action.INSTALL_PACKAGE', {
      data: contentUri,
      flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
      type: 'application/vnd.android.package-archive',
    });

    return { ok: true, message: 'Installer opened.' };
  } catch (e: any) {
    // Fallback: open URL in browser if direct install fails.
    try {
      await Linking.openURL(url);
      return { ok: true, message: 'Opened download URL in browser.' };
    } catch {
      return { ok: false, message: e?.message || 'Failed to download/install update.' };
    }
  }
}
