/**
 * The pages search engines should know about, the gallery and every example,
 * each with its screenshots (Google's image sitemap extension), so they can
 * appear in image search. Submitted once in Google Search Console, at
 * `https://melonjs.github.io/melonJS/examples/sitemap.xml`.
 */
import { examples, GALLERY_PREVIEW, SITE_URL } from "../catalog";
import { absolute, pageUrl } from "../catalog/seo";

const entry = (url: string, images: string[]) =>
	[
		"\t<url>",
		`\t\t<loc>${url}</loc>`,
		...images
			.filter(Boolean)
			.map(
				(image) =>
					`\t\t<image:image><image:loc>${absolute(image)}</image:loc></image:image>`,
			),
		"\t</url>",
	].join("\n");

export const GET = () => {
	const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${[
	entry(SITE_URL, [GALLERY_PREVIEW]),
	...examples.map((e) => entry(pageUrl(e), [e.preview, e.card])),
].join("\n")}
</urlset>
`;
	return new Response(body, {
		headers: { "Content-Type": "application/xml; charset=utf-8" },
	});
};
