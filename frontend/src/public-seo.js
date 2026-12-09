// Only the public marketing/help/legal pages belong in the sitemap.
export const publicSeo = Object.freeze({
  '/': ['Ledgerline | Trading Journal & Process Score', 'Plan, log, and review your trades in one journal. Score your decisions against your own rules, track risk, and spot repeat mistakes.'],
  '/about': ['About Ledgerline | A Trading Journal for Better Reviews', 'See why Ledgerline tracks how you trade and how the journal, sizing lab, and trade reviews fit together.'],
  '/support': ['Ledgerline Help Center', 'Get help with your Ledgerline account, trade journal, subscriptions, and imports, or open a support ticket.'],
  '/terms': ['Terms of Use | Ledgerline', 'Read the terms for using Ledgerline, including prepaid subscriptions, payments, and account rules.'],
  '/privacy': ['Privacy | Ledgerline', 'Learn what Ledgerline collects, why it needs that data, and how to export or delete it.'],
  '/cookies': ['Cookie Policy | Ledgerline', 'See which cookies and browser storage Ledgerline uses, why, and what you can control.'],
});

export const previewAsset = '/ledgerline-preview.png';
const imageAlt = 'Ledgerline Trading Journal. Trade by your own rules.';
export function metadata(site, path) {
  const entry=publicSeo[path];
  if(!Array.isArray(entry))return null;
  const [title, description]=entry;
  const canonical=new URL(path,site).href;
  const image=new URL(previewAsset,site).href;
  return {
    title, canonical,
    tags:[
      ['name','description',description],
      ['property','og:type','website'],
      ['property','og:site_name','Ledgerline'],
      ['property','og:title',title],
      ['property','og:description',description],
      ['property','og:url',canonical],
      ['property','og:image',image],
      ['property','og:image:type','image/png'],
      ['property','og:image:width','1200'],
      ['property','og:image:height','630'],
      ['property','og:image:alt',imageAlt],
      ['name','twitter:card','summary_large_image'],
      ['name','twitter:title',title],
      ['name','twitter:description',description],
      ['name','twitter:image',image],
      ['name','twitter:image:alt',imageAlt],
    ]
  };
}
