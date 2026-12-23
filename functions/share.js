/* Share links: https://huntducks.kayakguys.com/share?hunt=opener&score=425
 *
 * Facebook and other apps build the link preview (title, text, picture) from the page's Open Graph tags
 * and ignore any text the game hands them, so this tiny Cloudflare Pages Function answers the share link
 * with tags that carry the score and the hunt. People who open the link go straight on to the game.
 *
 * To give a new hunt its own preview, add a line to HUNTS and a 1200x630 picture in images/share/.
 * Hunts not listed here still share fine, with the general picture.
 */
const HUNTS = {
  teal: { name: 'September Teal', image: 'teal.jpg' },
  opener: { name: 'Opening Morning', image: 'opener.jpg' },
  late: { name: 'Big Water', image: 'late.jpg' },
  slough: { name: 'River Slough', image: 'slough.jpg' },
  field: { name: 'Flooded Field', image: 'field.jpg' },
  ice: { name: 'Ice Edge', image: 'ice.jpg' },
  timber: { name: 'Flooded Timber', image: 'timber.jpg' },
  fog: { name: 'Socked In', image: 'fog.jpg' },
  first: { name: 'Shooting Light', image: 'first.jpg' },
};
const GENERAL_IMAGE = 'general.jpg';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function onRequestGet({ request }) {
  const url = new URL(request.url);
  const hunt = HUNTS[url.searchParams.get('hunt') || ''] || null;
  const raw = url.searchParams.get('score') || '';
  const score = /^\d{1,5}$/.test(raw) ? Number(raw) : null; // only plain numbers make it into the preview
  const title = score == null ? 'Duck Hunting ID by Kayak Guys'
    : hunt ? `I scored ${score} on ${hunt.name} 🦆` : `I scored ${score} in Duck Hunting ID 🦆`;
  const desc = 'Play now, free in your browser. Shoot only the legal ducks: one wrong bird and the warden ends your hunt.';
  const image = `${url.origin}/images/share/${hunt ? hunt.image : GENERAL_IMAGE}`;
  const qs = new URLSearchParams({ ...(hunt ? { hunt: url.searchParams.get('hunt') } : {}), ...(score != null ? { score: String(score) } : {}) }).toString();
  const shareUrl = `${url.origin}/share${qs ? '?' + qs : ''}`;
  const play = `${url.origin}/?utm_source=share&utm_medium=social&utm_campaign=share_your_hunt`;
  const html = `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Kayak Guys">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(shareUrl)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="A kayak blind on a duck marsh, from the game Duck Hunting ID">
<meta name="twitter:card" content="summary_large_image">
<meta name="robots" content="noindex">
<script>location.replace(${JSON.stringify(play)});</script>
</head><body style="font-family:sans-serif;background:#0f171c;color:#f6f5ef;text-align:center;padding:40px">
<p>${esc(title)}</p><p><a style="color:#c9d48a" href="${esc(play)}">Play Duck Hunting ID</a></p>
</body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
