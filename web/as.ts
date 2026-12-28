/** The DM's look at someone else's device: the page is opened with ?as=<profile>, and everything it asks for is answered as for them. The server refuses any change. */
export const AS = new URLSearchParams(location.search).get('as') ?? '';
export const asThem = (url: string) =>
  AS ? `${url}${url.includes('?') ? '&' : '?'}as=${encodeURIComponent(AS)}` : url;
