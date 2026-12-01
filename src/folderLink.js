import { Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { byId } from './library';

// Folders live on the device that made them, so a shared folder's link carries the folder
// itself: its name and its photos, e.g. https://rummage-gold.vercel.app/folder?n=Ships&p=pd-1a2b,ix-104956
// Opening it shows that folder in Rummage, where it can be saved to My Archive.
const SITE = 'https://rummage-gold.vercel.app';

export const folderLink = (folder) =>
  `${SITE}/folder?n=${encodeURIComponent(folder.name)}&p=${folder.photos.map(encodeURIComponent).join(',')}`;

// Share a folder's link. Resolves to 'copied' when the link went to the clipboard instead
// (browsers without a share sheet), otherwise 'shared'.
export async function shareFolder(folder) {
  const url = folderLink(folder);
  if (Platform.OS === 'web') {
    if (navigator.share) {
      await navigator.share({ title: folder.name, url }).catch(() => {});
      return 'shared';
    }
    await Clipboard.setStringAsync(url);
    return 'copied';
  }
  await Share.share(Platform.OS === 'ios' ? { message: folder.name, url } : { message: `${folder.name}\n${url}` });
  return 'shared';
}

// The folder in the address the app was opened with, if any (web only). The address is then
// set back to the home page, so a reload doesn't open the folder again.
export function folderFromAddress() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const { pathname, search } = window.location;
  if (!/^\/folder\/?$/.test(pathname)) return null;
  window.history.replaceState(null, '', '/');
  const params = new URLSearchParams(search);
  const photos = (params.get('p') || '').split(',').map((id) => id.trim()).filter((id) => byId.has(id));
  if (!photos.length) return null;
  return { name: (params.get('n') || 'Shared folder').slice(0, 80), photos: [...new Set(photos)] };
}
