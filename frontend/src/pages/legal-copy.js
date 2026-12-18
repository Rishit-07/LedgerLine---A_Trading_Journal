// Draft legal text. Every statement here describes what Ledgerline does today. Bracketed items are for the operator and a lawyer to fill in.
export const legalDocuments = {
  privacy: {
    title: 'Privacy Policy',
    sections: [
      ['Who we are', 'Ledgerline is a trading journal built and run by the Ledgerline team in Bengaluru, Karnataka, India. It scores whether you kept your own rules, never your profit. You can reach us at ledgerline.team@gmail.com. Our Grievance Officer is Supreeth KR, at the same email and address. This policy explains what personal data we handle when you use the Ledgerline website and app, and the choices you have.'],
      [
        'What we collect',
        'Account: your email address and the name you give us. Google sign-in can also provide your Google profile name and photo.\nWhat you enter: trades, notes, forecasts, screenshots, rules and settings.\nMetaTrader: if you import a report or link an account, we receive the closed trades in it (symbol, times, entry, exit, stop and size) and the account and ticket numbers, which we use only to avoid importing the same trade twice. We never ask for your MetaTrader password, and the bridge we provide is read-only.\nPayments: when you buy a plan we record the order, the US-dollar price, the payment status and an invoice. Payment itself happens on the NOWPayments page. We never see your wallet keys or recovery phrase and we do not take card or bank details.\nPasskeys: if you add a passkey we store its public key, an ID, a name (by default the kind of device), a random handle, a use counter, and when it was added and last used. We never receive your fingerprint, face or screen-lock PIN. They stay on your device, which only tells us that you unlocked it.\nNewsletter: your email address and the date you subscribed, if you subscribe.\nSupport: what you send us through the contact form.\nTechnical: our servers process your IP address to apply rate limits and stop abuse, and keep error logs. If the optional error report is switched on it sends no message text, email addresses or request bodies. When a page is not found we log only the address asked for and the page that linked to it.\nIf you opt in to anonymous site analytics, we count views of general page categories to learn which parts of the site are used. The analytics record has no account ID, entered data, full private links, or browsing identifier. Our service also counts API requests, errors and response times in aggregate for operations. We do not use advertising trackers.',
      ],
      [
        'How we use it',
        'To run your journal, calculate your Trader Score, generate reports and AI answers, apply the monthly limits of your plan, process payments, send account and billing emails, keep the service secure and answer your messages. We use your newsletter address only to send the weekly process note if you subscribed. We do not sell your data and we do not use your journal to give investment advice to anyone else.',
      ],
      [
        'AI features',
        'When you use Ask your journal, AI trade review, AI habit insight or AI reports, the relevant parts of your journal are sent to a third-party AI provider (such as Groq or OpenAI, depending on how the service is set up) to write the answer. Each plan has an AI allowance, and we record how much of it you used. You can turn off AI reviews that use your records in Settings, Data and privacy.',
      ],
      [
        'Shared image moderation',
        'When image screening is enabled, we send a copy of new images meant to be shared with other LedgerLine users to OpenAI to check for sexual content before publishing. This includes new profile pictures, shared mentor profile photos, chat images, and images for clubs or community posts and replies. The check does not send the rest of the conversation, private journal screenshots, support attachments or mentor identity documents. We may keep an image from being shared if it is flagged or cannot be checked.',
      ],
      [
        'Mentor verification',
        'If you apply to become a verified mentor, we collect a photo taken with your camera during the application and up to three images of documents you choose to upload, such as a certificate or an ID. Only Ledgerline reviewers can see them, and each time a reviewer opens your application it is written to a log. They are never shown to students or other members. They are stored encrypted when encryption is set up on our servers. Withdrawing your application from the verification page deletes them. A person compares the photo with your documents; we do not run automatic face recognition. Do not upload anything you do not want us to see, and cover details that are not needed.',
      ],
      [
        'Location for event directions and travel times',
        'Your device location is used only when you tap Directions, Travel times or Parking nearby on an event. Your browser asks first. While the navigation screen is open, your browser keeps sharing your position with the page so it can follow you on the map. That position stays on your device, is not stored by us and is not logged. When we plan a route, work out travel times or look up parking, we send your starting point and the venue to our map and routing providers (TomTom or Geoapify) from our server, and they send back the route, times or places. We do not keep your starting point after the answer is sent. If you decline location, everything else works and you can open directions in Google Maps instead.',
      ],
      [
        'Who else handles your data',
        'Firebase Authentication (Google) for sign-in. Neon for our Postgres database. An email delivery provider to send our emails. NOWPayments to take crypto payments. TomTom and Geoapify for event routes, travel times and parking. OpenStreetMap map tiles, which your browser loads directly when you open a map, so their servers see your IP address and the area you view. AI providers for the features above, including OpenAI for shared image screening when enabled. Our hosting provider to serve the site, and Cloudflare for delivery and, where switched on, a bot check (Turnstile) on the support and newsletter forms. An error-reporting provider, only if we switch it on. These providers act on our behalf and may process data outside India. A blockchain transaction is public and permanent, and we cannot remove it.',
      ],
      [
        'Legal basis and who we share with',
        'We use your data to provide the service you asked for, to meet legal duties such as tax records, to keep the service secure, and where you have agreed, for the optional features you switch on. We share it only with the providers listed above to run Ledgerline, with a mentor or club when you choose to join and publish, and with authorities when the law requires. We do not sell your personal data and we do not share it for advertising.',
      ],
      [
        'Your rights',
        'In Settings, under Data and privacy, you can download account records, change optional settings, or request account deletion. You can correct profile details from your profile. For other requests about your data, use the Data request topic on the Support page or email ledgerline.team@gmail.com.',
      ],
      [
        'Transfers outside your country',
        'Our providers run servers in several countries, including outside India and the European Economic Area. Where the law needs it, we rely on the safeguards available, such as the provider\'s standard contract terms. [Lawyer to confirm the safeguards for your users.]',
      ],
      [
        'Where it is stored',
        'Your account and data are stored with the providers above. Our Neon development database is in Singapore. Access is limited to your account and to staff who need it to run the service.',
      ],
      [
        'Clubs, portfolios and sharing',
        'Your journal is private. Clubs and your public portfolio only show what you choose to publish, such as closed trades shown as percent or R and your Trader Score. Account size and currency amounts are never shown.',
      ],
      [
        'Cookies and local storage',
        'We use a small amount of storage on your device to keep you signed in and to remember your choices. We use no advertising cookies. Optional site analytics stores only your choice on this device, not an analytics ID. The details, and how to change your choice at any time, are in the Cookie Policy.',
      ],
      [
        'Your choices',
        'You can export your data, correct it, or delete your account from Settings. Deleting your account removes your journal, reports and uploads. Records we must keep for payments and tax stay for as long as the law requires.',
      ],
      [
        'Consent, access and erasure',
        'New accounts must confirm they are 18 or older, accept the Terms and acknowledge this Privacy Policy. This does not opt you into optional uses. Turn off page counts in Cookie settings, change the AI review setting under Data and privacy, or unsubscribe from the newsletter using its unsubscribe link. Contact us about data rights that do not have an in-app control.',
      ],
      [
        'Grievance officer',
        'If you have a complaint about how we handle your personal data or your account, contact our Grievance Officer.\nName: Supreeth KR\nEmail: ledgerline.team@gmail.com\nAddress: Bengaluru, Karnataka, India\nYou can also open a support ticket with the topic Grievance from the Support page; you can attach screenshots or a PDF to it. We acknowledge a complaint within 48 hours and aim to resolve it within 15 days. Please include the email on your Ledgerline account, what happened, and what you would like us to do. If you are not satisfied you can complain to the Data Protection Board of India.',
      ],
      [
        'Adults only',
        'Ledgerline is for people aged 18 or over. Before opening a new journal, we ask you to confirm that you are 18 or older. This is a self-declaration; we do not ask for a birth date or ID at signup and do not offer a parental-consent flow. If you believe a child is using Ledgerline, contact us through Support or ledgerline.team@gmail.com.',
      ],
      [
        'If something goes wrong',
        'If personal data is breached we tell affected people without delay, with what happened, what it may mean for them, what we did and who to contact, and we report to the Data Protection Board as the rules require.',
      ],
      [
        'Retention and security',
        'We keep your data while your account is open and remove it within [number] days of deletion. We use encryption in transit, hashed bridge tokens and access controls. Passkeys are stored as public keys only, and removing a passkey or deleting your account deletes them. No system is perfectly secure, but no system is perfectly secure.',
      ],
      ['Changes to this policy', 'If we change this policy in a way that matters, we tell you in the app or by email before it takes effect. The date at the top shows when this version was written.'],
    ],
  },
  terms: {
    title: 'Terms and Conditions',
    sections: [
      ['Acceptance', 'By creating an account or using Ledgerline you agree to these terms. If you do not agree, do not use the service.'],
      ['What Ledgerline is', 'Ledgerline is a journaling and analytics tool. It records and scores your own trading process. It is not investment, legal or tax advice, and we do not recommend trades.'],
      ['Your account', 'You sign in with Google, email and password, or a passkey and are responsible for activity on your account. You must be 18 or over. Anyone who can unlock a device that holds your passkey can sign in as you, so keep your devices locked and remove the passkey from any device you lose.'],
      ['Acceptable use', 'Do not post fake results, impersonate others, sell signals or tips through clubs, harass other members, or try to break, scrape or overload the service.'],
      [
        'Plans, limits and AI allowance',
        'The Free, Pro and Mentor plans include the tools and monthly limits shown on the Plans page. Limits reset each calendar month (UTC). AI features share a token allowance that depends on your plan; Pro and Mentor also have an hourly allowance, so a heavy hour means waiting before the next AI request. A failed AI request is not counted. We may change limits for future periods and will update the Plans page when we do.\nStudent seats: a Mentor plan covers up to 20 students in the mentor’s space. A student joins with the mentor’s invite and does not pay. The seat covers that space only and does not make the student’s account Pro. It lasts while the student stays in the space, the space is active and the mentor’s plan and verification are active (including the 3-day grace period). It ends when the student leaves or is removed, or when any of those stops. Students who want Pro tools outside the space buy Pro themselves.',
      ],
      [
        'Payments and plan periods',
        'Paid plans are paid in cryptocurrency through NOWPayments. Prices are in US dollars, and the amount in your coin is shown on the NOWPayments page when you pay. You buy a period (one month, three months or a year) and it ends when the period ends. Nothing renews automatically and nothing is charged later without you. We remind you 7 days and 1 day before the end. After the end you have 3 days of grace, then the account returns to Free and you keep everything you logged. A Mentor space becomes read-only and its join links pause. Student seats in that space end at the same time, and students keep their own journal. An introductory price applies only where the Plans page says so. Prices exclude any tax unless shown, and we issue an invoice for each payment. [GST and invoice wording to be confirmed.]',
      ],
      ['Digital delivery', 'There is no physical delivery. Your paid features unlock in Ledgerline after the payment is confirmed. You can check payment status in Subscriptions. If you have paid but your plan has not unlocked, contact support.'],
      ['Cancelling a payment', 'You can cancel an unpaid checkout from Subscriptions. If you already sent funds, check the payment status or contact support before starting again. Paid plan periods do not renew automatically.'],
      [
        'Refunds',
        'Crypto payments cannot be reversed by us automatically, so purchases are not refundable by default. If you paid the wrong amount or were charged twice, contact support and we will review it; a payment we cannot match to an order is held for review and not credited until we do. If we agree to a refund, we send it in cryptocurrency to a wallet address you give us (never to a card or bank), record it against your order, and end the access that payment gave if the whole payment is refunded. [Confirm refund terms with a lawyer.]',
      ],
      ['MetaTrader connection', 'The report import is available on every plan, with a monthly cap on Free. Live sync needs Pro and a read-only bridge you install yourself. You are responsible for the account you connect and for keeping your bridge token private; you can revoke it at any time. Trades without a stop-loss are skipped because the scoring needs it. We do not place, change or close trades.'],
      [
        'Community rules',
        'Clubs, Mentor spaces and the Network are for talking about process. Do not post trade calls, tips, price targets, signals or paid recommendations, and do not promise or imply profit. Mentors may teach how to plan, size and review. A mentor who wants to give securities advice for a fee must be registered with SEBI and show that registration. We remove posts that break these rules.',
      ],
      ['Your content', 'You own what you enter. You give us a licence to store and process it to run the service, to send the parts you choose to our AI provider, and to show what you choose to publish to your clubs or public portfolio.'],
      ['Clubs and competitions', 'Club rankings use rule-following and risk-adjusted results in percent and R. We may remove entries that look fabricated and we may end a competition early.'],
      ['Ending your account', 'You can delete your account from Settings at any time. We may suspend or close an account that breaks these terms, and we tell you why unless the law stops us.'],
      ['Licence and restrictions', 'We give you a limited, non-exclusive, non-transferable, revocable licence to use Ledgerline for your own trading journal. You may not sell, rent or sublicense it; copy, reverse-engineer or create derivative works from it; use it to build a competing product; scrape it or use bots or automated means to access it other than the tools we provide; probe or bypass its security or limits; or use it to break the law.'],
      ['Ownership and feedback', 'Ledgerline, its software, design, scoring methods and brand belong to us or our licensors; these terms give you no ownership of them. If you send us feedback or ideas, we may use them without owing you anything, and we will not name you without asking.'],
      ['Third-party services', 'Sign-in, email, AI, payment and hosting providers are run by other companies under their own terms. We do not control them and are not responsible for their outages or actions, though we choose them with care. Your dealings with other members, mentors or clubs are between you and them; we may step in to enforce these rules but are not obliged to.'],
      ['No investment advice, no guarantee of results', 'Trading carries a risk of loss. Scores, reviews, AI answers and club rankings describe your process, not your future results, and are not a recommendation to buy or sell anything. You alone decide what to trade and you accept the risk of those decisions.'],
      ['Availability and changes', 'We work to keep Ledgerline running but do not promise it will always be available or error-free. We may change, pause or remove features, and we will give notice in the app or by email for changes that remove something you paid for. Back up what matters using the export in Settings.'],
      ['Disclaimers', 'To the fullest extent the law allows, Ledgerline is provided "as is" and "as available", without warranties of any kind, including that it is accurate, uninterrupted, or fit for a particular purpose. Nothing in these terms limits rights you have under law that cannot be waived.'],
      ['Limit of liability', 'To the fullest extent the law allows, we are not liable for lost profits, trading losses, lost data or any indirect or consequential loss arising from your use of Ledgerline. Our total liability for any claim is limited to the greater of [amount] and what you paid us in the six months before the event that caused the claim. Nothing here limits liability that the law does not allow to be limited. [Lawyer to confirm the amount and wording.]'],
      ['Your responsibility to us', 'You are responsible for what you post and for breaking these terms. If a claim is brought against us because of content you published or because you broke these terms or the law, you agree to cover our reasonable costs of dealing with it, to the extent the law allows. [Lawyer to confirm.]'],
      ['Governing law and disputes', 'These terms are governed by the laws of India. Please contact us first at ledgerline.team@gmail.com so we can try to fix the problem informally. If that does not work, the courts at Bengaluru, Karnataka have jurisdiction, unless a mandatory consumer law gives you the right to go to your local court. [Lawyer to confirm; arbitration is not used.]'],
      ['General', 'These terms, the Privacy Policy and the Cookie Policy are the whole agreement between you and us about Ledgerline. If part of them cannot be enforced, the rest still applies. If we do not enforce something straight away, we have not given it up. You may not transfer your account or rights to someone else; we may transfer ours if the service is sold or merged, and will tell you. We may send you notices by email or in the app. Ledgerline commits to keeping its pages usable with a keyboard and a screen reader; tell us if something is not.'],
      ['Changes to these terms', 'If we change these terms in a way that matters, we tell you in the app or by email before it takes effect. If you keep using Ledgerline after that, the new terms apply.'],
    ],
  },
  cookies: {
    title: 'Cookie Policy',
    sections: [
      ['What this covers', 'Cookies and similar storage (local storage, session storage and IndexedDB) are small pieces of data a website keeps in your browser. This page lists everything Ledgerline keeps there, so the list matches what the code does.'],
      [
        'Essential storage (always on)',
        'These are needed to sign you in and keep the service safe, so they do not ask for consent.\nSign-in session: Firebase Authentication keeps your signed-in session on this device, until you sign out.\nPasskeys: the passkey itself is kept by your device or password manager, not by Ledgerline in the browser. Ledgerline stores nothing extra in this browser for it.\nTwo-step sign-in: a short-lived token for the current browser tab, if you use two-step sign-in.\nSignup confirmation: temporarily remembers your confirmation in this tab while you finish setting up your account.\nPayment in progress: remembers the order you are paying for in this tab so the page can show its status.\nNotification device ID: a random ID that lets this browser receive your notifications, if you turn them on.\nInterface hints: small flags such as "this approval notice was already shown" and the Ledger bot timing in this tab, so a notice is not repeated.\nTheme during this visit: if you switch themes, this tab keeps your choice as you move between pages. Signing out clears this temporary setting.\nYour storage choice: remembers what you picked in the banner.',
      ],
      [
        'Preferences (only if you allow them)',
        'These are conveniences. They are saved between visits only if you choose "Remember theme and bot preferences between visits", and these saved preferences are deleted if you choose "Essential only".\nTheme: whether you use light or dark.\nLedger bot setting: whether the bot pops in and out on this device.\nWithout them everything still works; the theme and bot setting simply follow the defaults each visit (signed-in accounts keep the bot setting on the server).',
      ],
      ['Anonymous site analytics (optional)', 'Off unless you turn it on in Cookie settings. We remember this choice and send only a general page category for aggregate counts. We do not send the account name, text you enter, or the private part of a link. Turn it off at any time to stop future page-view counts.'],
      ['What we do not use', 'No advertising or retargeting cookies, social-media trackers, analytics IDs, or fingerprinting.'],
      ['Other websites', 'Google sign-in and the NOWPayments payment page are run by Google and NOWPayments, and the bot check on some forms, where switched on, is run by Cloudflare. They set their own cookies under their own policies, and Ledgerline does not control them.'],
      ['Change your choice', 'Use "Cookie settings" in the footer of this site, or in Settings, Data and privacy, at any time. You can also clear site data in your browser; you will be signed out and asked again.'],
    ],
  },
};
