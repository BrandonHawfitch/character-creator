/** In which campaign, and through whose eyes, this page asks the server for things. */
const asked = new URLSearchParams(location.search);
/** The DM's look at someone else's device: the page is opened with ?as=<profile>, and everything it asks for is answered as for them. The server refuses any change. */
export const AS = asked.get('as') ?? '';
/** A DM who plays a character too: this tab works as a player's own device, with everything a player can do. */
export const PLAYING = asked.get('play') ?? '';

/** Remembered for the tab, so two tabs can show two campaigns, and for the next visit on this device. */
let at = asked.get('in') ?? (AS ? '' : (sessionStorage.getItem('campaign') ?? localStorage.getItem('campaign') ?? ''));
/** The campaign that is open. 'none' is the place of characters that aren't in one. */
export const campaign = () => at;
export function setCampaign(id: string) {
  at = id;
  if (AS || asked.has('in')) return;
  sessionStorage.setItem('campaign', id);
  localStorage.setItem('campaign', id);
}
/** This app as a player's device, for a DM's own characters. */
export const playUrl = (id: string, hash: string) =>
  `/?play=${encodeURIComponent(id)}&in=${encodeURIComponent(at)}${hash}`;
const query = () =>
  [(AS || PLAYING) && `as=${encodeURIComponent(AS || PLAYING)}`, at && `in=${encodeURIComponent(at)}`]
    .filter(Boolean)
    .join('&');
export function asThem(url: string) {
  const q = query();
  return q ? `${url}${url.includes('?') ? '&' : '?'}${q}` : url;
}
