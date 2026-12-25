// Kirim URL publik dari sitemap ke IndexNow (Bing, Yandex, Seznam, Naver, dll).
// Key bersifat publik; file verifikasi ada di public/<key>.txt.
const ORIGIN = (process.env.INDEXNOW_ORIGIN || 'https://klinik-system.pages.dev').replace(/\/$/, '');
const KEY = process.env.INDEXNOW_KEY || '4d020a1c187f5b02d0ba5f49f823f7ee';
const KEY_LOCATION = `${ORIGIN}/${KEY}.txt`;
const SITEMAP = `${ORIGIN}/sitemap.xml`;
const ENDPOINT = 'https://api.indexnow.org/indexnow';

const sitemapRes = await fetch(SITEMAP);
if (!sitemapRes.ok) {
  console.error(`Gagal mengambil sitemap: ${sitemapRes.status}`);
  process.exit(1);
}
const xml = await sitemapRes.text();
const urlList = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)]
  .map((match) => match[1].trim())
  .filter((url) => url.startsWith(`${ORIGIN}/`));

if (urlList.length === 0) {
  console.error('Tidak ada URL publik di sitemap.');
  process.exit(1);
}

const res = await fetch(ENDPOINT, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: new URL(ORIGIN).host, key: KEY, keyLocation: KEY_LOCATION, urlList }),
});
console.log(`IndexNow: ${res.status} ${res.statusText || ''}`.trim());
console.log(`URL dikirim: ${urlList.length}`);
console.log(urlList.join('\n'));
if (!res.ok && res.status !== 202) process.exit(1);
