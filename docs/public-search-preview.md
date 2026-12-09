# Public search and sharing

The public homepage and five support/about/legal pages ship distinct titles, descriptions and canonical URLs in the first HTML response. Social clients receive an absolute Open Graph image URL and a large Twitter/X card. The card source is `design/share-preview.svg`; the public PNG is 1200 × 630. No private or signed-in pages enter the sitemap.

Set `SITE_URL` to the public origin at build time if the site moves to a custom domain. After deployment, fetch the homepage and `/about` as raw HTML, open `/ledgerline-preview.png`, and verify that `/robots.txt` points to `/sitemap.xml`. Open Google Search Console for the verified URL-prefix property, submit `sitemap.xml` if it is not already present, then use URL Inspection to check the homepage. A sitemap helps Google discover pages but does not confirm indexing.
