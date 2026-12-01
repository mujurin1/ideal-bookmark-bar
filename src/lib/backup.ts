// 全データの書き出し / 読み込み（ストア公開後に拡張 ID が変わったときや、別の PC への移行用）
import { unwrap } from 'solid-js/store';
import { langSetting, t } from '../i18n';
import { bgState, imagesForBackup, restoreImages } from './background';
import {
  backupFileName,
  base64ToBytes,
  bytesToBase64,
  makeBackupFile,
  parseBackup,
  summarizeBackup,
  type BackupData,
  type ImageData,
} from './backupPure';
import { favoritesForBackup, replaceFavorites } from './favorites';
import { cornerForBackup, replaceCorner } from './corner';
import { fontState } from './font';
import { layoutForBackup, suspendPersistence } from './layout';
import { ntpState } from './ntp';

const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(unwrap(v))) as T;

async function blobToImage(b: Blob | undefined): Promise<ImageData | undefined> {
  if (!b) return undefined;
  return { type: b.type || 'image/png', base64: bytesToBase64(new Uint8Array(await b.arrayBuffer())) };
}

const imageToBlob = (img: ImageData) => new Blob([base64ToBytes(img.base64) as BlobPart], { type: img.type });

/** 全データを集める（doodle のキャッシュは含めない） */
export async function collectBackup(): Promise<BackupData> {
  const { layout, decor } = layoutForBackup();
  const imgs = await imagesForBackup();
  const data: BackupData = {
    layout,
    decor,
    bg: plain(bgState.settings) as unknown as Record<string, unknown>,
    font: plain(fontState) as unknown as Record<string, unknown>,
    ntp: plain(ntpState) as unknown as Record<string, unknown>,
    lang: langSetting(),
    favorites: favoritesForBackup(),
    corner: cornerForBackup(),
  };
  if (bgState.theme) data.theme = plain(bgState.theme) as unknown as Record<string, unknown>;
  const bgImage = bgState.settings.source === 'idb' ? await blobToImage(imgs.bg) : undefined;
  if (bgImage) data.bgImage = bgImage;
  const attribImage = bgState.theme?.hasAttribution ? await blobToImage(imgs.attrib) : undefined;
  if (attribImage) data.attribImage = attribImage;
  return data;
}

export async function downloadBackup() {
  const now = new Date();
  const file = makeBackupFile(await collectBackup(), now);
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = backupFileName(now);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const TOAST_KEY = 'ibb-after-import';

/**
 * ファイルを読み込む。確認ダイアログで内容を見せ、了承されたら含まれている項目だけを上書きして、
 * ページを再読み込みして全 store に反映する（Undo の履歴も捨てる）。
 */
export async function importBackupFile(file: File): Promise<void> {
  const data = parseBackup(await file.text());
  if (!data) throw new Error(t('import.invalid'));
  const summary = summarizeBackup(data);
  if (!summary.length) throw new Error(t('import.nothing'));
  const items = summary.map((s) => `• ${t(s.key, s.n !== undefined ? { n: s.n } : undefined)}`).join('\n');
  if (!confirm(t('import.confirm', { items }))) return;

  suspendPersistence();
  const local: Record<string, unknown> = {};
  if (data.layout) local.layout = data.layout;
  if (data.decor) local.decor = data.decor;
  if (data.bg) local.bg = data.bg;
  if (data.theme) local.theme = data.theme;
  if (data.font) local.font = data.font;
  if (data.ntp) local.ntp = data.ntp;
  if (data.lang && data.lang !== 'auto') local.lang = data.lang;
  await chrome.storage.local.set(local);
  if (data.lang === 'auto') await chrome.storage.local.remove('lang');
  await restoreImages({
    bg: data.bgImage ? imageToBlob(data.bgImage) : undefined,
    attrib: data.attribImage ? imageToBlob(data.attribImage) : undefined,
  });
  if (data.favorites) await replaceFavorites(data.favorites);
  if (data.corner) await replaceCorner(data.corner);

  sessionStorage.setItem(TOAST_KEY, '1');
  location.reload();
}

/** 読み込み後の再読み込みで「読み込みました」を出すか */
export function takeImportedFlag(): boolean {
  const v = sessionStorage.getItem(TOAST_KEY);
  sessionStorage.removeItem(TOAST_KEY);
  return v === '1';
}
