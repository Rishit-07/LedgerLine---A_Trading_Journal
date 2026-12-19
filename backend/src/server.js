import {createCommunityFeedHandler} from './community-feed.js';
import {activePlan} from './entitlements.js';
import {createProfilePictureHandler} from './profile-picture.js';
import {startBillingMail} from './billing-mail.js';
import {createBillingApi} from './report-billing.js';
import {billingProfile} from './billing-profile.js';
import {startMentorMail} from './mentor-mail.js';
import {mentorVerification,eligibleReviewer,isReviewerEmail} from './mentor-verification.js';
import {reportApi} from './reports.js';
import {createEventsApi,createEventCardHandler,createEventFeedHandler} from './events-api.js';
import {sendEventReminders} from './events.js';
import {createEventMailer} from './event-mail.js';
import {createEventCalendar} from './event-google.js';
import { createServer } from 'node:http';
import { cert, initializeApp } from 'firebase-admin/app';
import { checkSession, createTwoStepApi } from './two-step.js';
import { configureErrorReport, reportError } from './error-report.js';
import { createAppCheckGate } from './app-check.js';
import { getAuth } from 'firebase-admin/auth';
import pg from 'pg';
import { databaseConnectionString } from './database-connection.js';
import { isEmail, readJson, send } from './http.js';
import { createAccountDataApi } from './account-data.js';
import { acceptsSignup, createNewAccount } from './signup.js';
import { moderationAccount, moderationDenial, activeModerationView } from './account-moderation.js';
import { LIMITS, clientAddress, createRateLimiter, createSharedLimiter, limitClassFor, safely } from './guard.js';
import { createDashboardHandler, createTradeHandler } from './dashboard.js';
import { createBrokerCsvHandler } from './broker-csv.js';
import { createLayoutApi } from './dashboard-layout.js';
import { createClockApi } from './clock-prefs.js';
import { createTwoStepWelcomeHandler } from './two-step-welcome.js';
import { createDashboardTourHandler } from './dashboard-tour.js';
import { createWorkspaceTourHandler } from './workspace-tour.js';
import { createPlanHandler } from './plan.js';
import { createWorkspaceApi } from './workspace.js';
import { groupHandler } from './group-api.js';
import { createClubPresenceHandler } from './club-presence.js';
import { createCalendarHandlers } from './calendar.js';
import { createOnboardingHandler } from './onboarding.js';
import { createNewsletterApi } from './newsletter.js';
import { createMentorshipApi } from './mentorship.js';
import { createMentorToolsApi } from './mentor-tools.js';
import { createMetaTraderApi } from './metatrader.js';
import { createOpeningApi } from './opening.js';
import { createLedgerBotApi } from './ledger-bot.js';
import { createNotificationApi, notify } from './notifications.js';
import { createNotificationSettingsApi } from './notification-settings.js';
import { configureDelivery, createSenders, flushPending } from './notification-delivery.js';
import { getMessaging } from 'firebase-admin/messaging';
import { createTicketApi } from './support-tickets.js';
import { createDeviceSessions } from './device-sessions.js';
import { createPasskeyApi, passkeySession } from './passkeys.js';
import { createChat } from './chat.js';
import { imageScreeningProbe } from './image-moderation.js';
import { createHealthHandlers, LIVE_PATH, READY_PATH } from './health.js';
import { createStreakStore } from './streak-store.js';
import { createStreakApi } from './streak-api.js';
import { runStreakMaintenance } from './streak-maintenance.js';
import { runNotificationReminders } from './notification-reminders.js';
import { prepareWelcome, readMailConfig, startWelcomeDelivery } from './welcome-email.js';
import { createTurnstile } from './turnstile.js';
import { createBillingAdminApi } from './billing-admin.js';
import { createRewardsApi } from './rewards.js';
import { createAdminUsersApi } from './admin-users.js';
import { createAdminHubApi } from './admin-hub.js';
import { createSiteAnalytics } from './site-analytics.js';

const projectId = process.env.FIREBASE_PROJECT_ID;
const connectionString = process.env.DATABASE_URL;
if (!projectId || !connectionString) {
  throw new Error('Set FIREBASE_PROJECT_ID and DATABASE_URL in backend/.env.local.');
}

const hasAdminCreds = Boolean((process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) || process.env.GOOGLE_APPLICATION_CREDENTIALS);
const firebaseApp = initializeApp({
  projectId,
  ...(process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY
    ? { credential: cert({ projectId, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n') }) }
    : {}),
});
if (!hasAdminCreds && process.env.NODE_ENV !== 'production') {
  console.warn('Firebase Admin credentials not set; skipping token revocation checks in local development.');
}
const auth = getAuth(firebaseApp);
const appCheckGate = createAppCheckGate(firebaseApp);
const pool = new pg.Pool({
  connectionString: databaseConnectionString(connectionString),
  connectionTimeoutMillis: 5000,
  max: Number(process.env.DATABASE_POOL_MAX ?? 10),
  idleTimeoutMillis: 30_000,
  // A stuck query must not hold a connection (and a request) forever.
  statement_timeout: 15_000,
  idle_in_transaction_session_timeout: 30_000,
});
pool.on('error', () => console.error('An idle database connection failed.'));
const mailConfig = readMailConfig(process.env);
startMentorMail(pool,mailConfig);
startBillingMail(pool,mailConfig);
const deliverWelcome = startWelcomeDelivery(pool, mailConfig);

// Which accounts have two-step sign-in on. Remembered briefly so ordinary requests do not each query the database.
const devices = createDeviceSessions(pool, { authenticate: (...args) => authenticateRequest(...args), notify: (uid, kind, details) => notify(pool, uid, kind, details).catch(() => null) });
const passkeys = createPasskeyApi(pool, { authenticate: (...args) => authenticateRequest(...args), firebaseAuth: auth, notify: (uid, kind, details) => notify(pool, uid, kind, details).catch(() => null) });

function signupRequired(response) {
  send(response, 403, { error: 'Confirm you are 18 or older and accept the terms to create your Ledgerline account.', reason: 'signup_required' });
}

async function authenticateRequest(request, response, { skipSecondStep = false, skipDevice = false, allowUnenrolled = false, optional = false } = {}) {
  const deny = (status, body) => { if (!optional) send(response, status, body); };
  const token = request.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) {
    deny(401, { error: 'Sign in to continue.' });
    return;
  }
  let claims;
  try {
    // Changes and data downloads also check that the sign-in was not revoked or its account deleted.
    // Plain reads skip that extra Firebase round trip to stay fast.
    const target = new URL(request.url, 'http://localhost');
    const path = target.pathname;
    const privilegedRead = path.startsWith('/api/admin') || path.endsWith('-admin')
      || (path === '/api/events' && target.searchParams.get('scope') === 'moderation')
      || (path === '/api/chat' && (target.searchParams.get('export') === 'zip' || target.searchParams.has('file')))
      || ['/api/account/export', '/api/mentor-review', '/api/billing/needs-review', '/api/billing/invoice', '/api/billing/status', '/api/mfa/status', '/api/ticket-files'].includes(path);
    const sensitive = (hasAdminCreds || process.env.NODE_ENV === 'production')
      && (!['GET', 'HEAD'].includes(request.method) || privilegedRead);
    claims = await auth.verifyIdToken(token, sensitive);
  } catch {
    deny(401, { error: 'Sign in again to continue.' });
    return;
  }
  if (claims.email_verified !== true) {
    deny(403, { error: 'Verify your email address to continue.' });
    return;
  }
  const accountState = await moderationAccount(pool, claims.uid, { includeMfa: true });
  if (!allowUnenrolled && !accountState) {
    if (!optional) signupRequired(response);
    return;
  }
  // Accounts that turned on two-step sign-in need the code entered for this sign-in before anything else.
  claims.mfa = false;
  if (accountState?.mfaEnrolledAt) {
    if (!process.env.FIELD_ENCRYPTION_KEY) {
      deny(503, { error: 'Two-step verification is temporarily unavailable.' });
      return;
    }
    if ((!isReviewerEmail(claims.email) && passkeySession(claims)) || checkSession(request.headers['x-mfa-session'], claims.uid, claims.auth_time, accountState.mfaEnrolledAt)) claims.mfa = true;
    else if (!skipSecondStep) {
      deny(401, { error: 'Enter your two-step code to continue.', mfaRequired: true });
      return;
    }
  }
  const denied = moderationDenial(accountState,request.method,request.url,{skipSecondStep,mfa:claims.mfa});
  if (denied) { deny(403, denied); return; }
  claims.moderation = activeModerationView(accountState);
  if (!skipDevice && !skipSecondStep) {   // the two-step routes must work before a device is registered
    const blocked = await devices.check(claims, request).catch(() => ({
      status: 503, body: { error: 'Device verification is temporarily unavailable. Try again shortly.' },
    }));
    if (blocked) { deny(blocked.status, blocked.body); return; }
  }
  if (!allowUnenrolled) chat?.touch?.(claims.uid);
  return claims;
}

async function loadAccount(request, response) {
  const claims = await authenticateRequest(request, response, { allowUnenrolled: true });
  if (!claims) return;
  const { uid } = claims;
  const signup = request.headers['content-type'] ? await readJson(request, 1024) : {};
  const find = `SELECT a.created_at AS "createdAt", p.display_name AS "displayName",
    p.onboarded_at IS NOT NULL AS "onboardingCompleted", encode(p.profile_picture,'base64') AS avatar FROM ledgerline_accounts a
    LEFT JOIN user_profile p ON p.user_id = a.firebase_uid WHERE a.firebase_uid = $1`;
  // The menu reports the same effective plan used for access. An unavailable plan must not block sign-in.
  async function accountSummary(record) {
    const admin=eligibleReviewer(claims);
    const entitlement=!admin&&record?.onboardingCompleted
      ? await activePlan(pool,uid).catch(()=>null) : null;
    return {...record,admin,plan:entitlement?.plan??null,planActiveUntil:entitlement?.expiresAt??null,moderation:claims.moderation};
  }
  try {
    const existing = await pool.query(find, [uid]);
    if (existing.rowCount) {
      send(response, 200, await accountSummary(existing.rows[0]));
      return;
    }
    if (!acceptsSignup(signup.data)) {
      signupRequired(response);
      return;
    }
    const welcome = prepareWelcome(mailConfig, claims);
    const created = await createNewAccount(pool, uid, welcome);
    const result = created.rowCount
      ? { createdAt: created.rows[0].created_at, displayName: null, onboardingCompleted: false, newlyCreated: true }
      : (await pool.query(find, [uid])).rows[0];
    send(response, 200, await accountSummary(result));
    if (created.rowCount && welcome) deliverWelcome();
  } catch (error) {
    console.error('Could not prepare the Ledgerline account in Postgres (' + (error.code ?? 'unknown error') + ').');
    send(response, 503, { error: 'Your Ledgerline profile is unavailable.' });
  }
}

// A visitor can open a ticket; if they are signed in the ticket is linked to their account.
const identify = async (request) => {
  // A denied or unavailable identity must not attach this report to an account.
  const claims = await authenticateRequest(request, null, { optional: true }).catch(() => null);
  return claims?.email ? claims : null;
};
const chat = createChat(pool, { authenticate: authenticateRequest, auth, notify: (uid, kind, details) => notify(pool, uid, kind, details).catch(() => null) });
const tickets = createTicketApi(pool, mailConfig, { authenticate: authenticateRequest, identify, auth, notify: (uid, kind, details) => notify(pool, uid, kind, details).catch(() => null) });
const notifications = createNotificationApi(pool, authenticateRequest);
const notificationMessaging = hasAdminCreds ? getMessaging(firebaseApp) : null;
const notificationSettings = createNotificationSettingsApi(pool, authenticateRequest, {
  email: Boolean(mailConfig),
  push: Boolean(notificationMessaging),
});
const billingApiHandlers = createBillingApi(pool, { authenticate: authenticateRequest });
const mentorship = createMentorshipApi(pool, { authenticate: authenticateRequest, cancelMentorPlan: billingApiHandlers.cancelMentorPlan, planTerm: billingApiHandlers.planTerm });
const mentorTools = createMentorToolsApi(pool, { authenticate: authenticateRequest });
const metatrader = createMetaTraderApi(pool, { authenticate: authenticateRequest });
const openingApi = createOpeningApi(pool, { authenticate: authenticateRequest });
const newsletter = createNewsletterApi(pool, { authenticate: authenticateRequest, mail: mailConfig, auth });
configureDelivery(createSenders({ pool, mail: mailConfig, messaging: notificationMessaging }));
const accountData = createAccountDataApi(pool, authenticateRequest, auth);
const twoStep = createTwoStepApi(pool, authenticateRequest);
const calendar = createCalendarHandlers(pool, authenticateRequest);
const streaks = createStreakStore(pool);
const streak = createStreakApi(pool, authenticateRequest, streaks, { notify: (uid, kind, details) => notify(pool, uid, kind, details).catch(() => null) });
const saveTrade = createTradeHandler(streaks, authenticateRequest);
const workspace = createWorkspaceApi(pool, authenticateRequest, { getMarketNews: calendar.getMarketNews });
const reports=reportApi(pool,authenticateRequest);
const eventOrigin=mailConfig?.origin??(process.env.APP_URL?new URL(process.env.APP_URL).origin:'https://ledgerline.app');
const eventCalendar=createEventCalendar(pool,{origin:eventOrigin});
const sendEventMail=mailConfig?async({to,subject,text,html,attachments=[]})=>{
  if(mailConfig.provider==='gmail')return mailConfig.transporter.sendMail({from:mailConfig.from,to:{address:to},subject,text,html,attachments});
  const resp=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+mailConfig.apiKey,'Content-Type':'application/json'},body:JSON.stringify({from:mailConfig.from,to:[to],subject,text,html,attachments:attachments.map(a=>({filename:a.filename,content:a.content.toString('base64'),content_id:a.cid}))}),signal:AbortSignal.timeout(8000)});
  if(!resp.ok)throw Error('Event email deferred');
}:null;
const eventNotify=(uid,kind,details)=>notify(pool,uid,kind,details).catch(()=>null);
const eventsApi=createEventsApi(pool,authenticateRequest,{
  origin:eventOrigin,calendar:eventCalendar,notify:eventNotify,
  lookupUid:async(email)=>{try{const user=await auth.getUserByEmail(email);const {rows}=await pool.query('SELECT 1 FROM ledgerline_accounts WHERE firebase_uid=$1',[user.uid]);return rows.length?user.uid:null;}catch{return null;}},
  mailEvent:createEventMailer({pool,send:sendEventMail,auth,origin:eventOrigin}),
});
const billing=billingApiHandlers.handler;
const turnstile = createTurnstile();
const billingAdmin = createBillingAdminApi(pool, { authenticate: authenticateRequest });
const rewards = createRewardsApi(pool, { authenticate: authenticateRequest });
const adminHub = createAdminHubApi(pool, { authenticate: authenticateRequest });
const adminUsers = createAdminUsersApi(pool, { authenticate: authenticateRequest, auth });
const siteAnalytics = createSiteAnalytics();
let analyticsHealth = { database: 'unknown', checkedAt: null };
const routes = new Map([
  ...['overview','invoice','status'].map(key=>['/api/billing/'+key,{methods:['GET'],handler:billing}]),
  ['/api/billing/profile',{methods:['GET','PUT'],handler:billingProfile(pool,authenticateRequest)}],
  ['/api/billing/checkout',{methods:['POST','GET'],handler:billing}],
  ['/api/billing/cancel',{methods:['POST'],handler:billing}],
  ['/api/billing/celebration',{methods:['POST'],handler:billing}],
  ['/api/billing/needs-review',{methods:['GET','POST'],handler:billing}],
  ['/api/billing-admin',{methods:['GET','POST'],handler:billingAdmin.handler}],
  ['/api/rewards',{methods:['GET','POST'],handler:rewards.handler}],
  ['/api/rewards/certificate',{methods:['GET'],handler:rewards.handler}],
  ['/api/admin',{methods:['GET'],handler:adminHub.handler}],
  ['/api/analytics/page-view', {methods:['POST'],handler:siteAnalytics.handlePageView}],
  ['/api/admin/analytics', {methods:['GET'],handler:async (request, response) => {
    const claims = await authenticateRequest(request, response);
    if (!claims) return;
    if (!eligibleReviewer(claims)) return send(response, 403, { error: 'Reviewers only.' });
    return siteAnalytics.handleAnalytics(request, response, analyticsHealth);
  }}],
  ['/api/admin-users',{methods:['GET','POST'],handler:adminUsers.handler}],
  ['/api/admin-audit',{methods:['GET'],handler:adminUsers.audit}],
  ['/api/billing/nowpayments/webhook',{methods:['POST'],handler:billing}],
  ['/api/reports',{methods:['GET'],handler:reports}],
  ['/api/ai/report',{methods:['POST','DELETE'],handler:reports}],
  ['/api/reports/preferences',{methods:['GET','PUT'],handler:reports}],
  ['/api/group-link',{methods:['GET'],handler:async(req,res)=>{
    if(!await authenticateRequest(req,res))return;
    const id=new URL(req.url,'http://localhost').searchParams.get('id');
    try {
      const {rows}=await pool.query('SELECT kind FROM community_before_split.backup_clubs WHERE id::text=$1',[id]);
      send(res,200,{destination:rows.length?(rows[0].kind==='space'?'/spaces/':'/clubs/')+id:'/clubs'});
    }catch{send(res,503,{error:'Group link unavailable.'});}
  }}],
  ['/api/mentor-verification',{methods:['GET','POST'],handler:mentorVerification(pool,authenticateRequest,auth)}],
  ['/api/mentor-review',{methods:['GET','POST'],handler:mentorVerification(pool,authenticateRequest,auth,true)}],
  ['/api/clubs/presence', {methods:['POST'],handler:createClubPresenceHandler(pool,authenticateRequest)}],
  ['/api/clubs', {methods:['GET','POST'],handler:groupHandler(pool,authenticateRequest,'club')}],
  ['/api/events', {methods:['GET','POST'],handler:eventsApi}],
  ['/api/event-card', {methods:['GET'],handler:createEventCardHandler(pool)}],
  ['/api/event-feed', {methods:['GET'],handler:createEventFeedHandler(pool,{origin:eventOrigin})}],
  ['/api/community-feed', {methods:['GET','POST'],handler:createCommunityFeedHandler(pool,authenticateRequest)}],
  ['/api/spaces', {methods:['GET','POST'],handler:groupHandler(pool,authenticateRequest,'space')}],
  ['/api/account', { methods: ['PUT', 'DELETE'], handler: (request, response) => (request.method === 'DELETE' ? accountData.remove : loadAccount)(request, response) }],
  ['/api/mfa/status', { methods: ['GET'], handler: (request, response) => twoStep.status(request, response) }],
  ['/api/mfa/setup', { methods: ['POST'], handler: (request, response) => twoStep.setup(request, response) }],
  ['/api/mfa/enable', { methods: ['POST'], handler: (request, response) => twoStep.enable(request, response) }],
  ['/api/mfa/verify', { methods: ['POST'], handler: (request, response) => twoStep.verify(request, response) }],
  ['/api/mfa/disable', { methods: ['POST'], handler: (request, response) => twoStep.disable(request, response) }],
  ['/api/account/clear-trades', { methods: ['POST'], handler: (request, response) => accountData.clearTrades(request, response) }],
  ['/api/account/export', { methods: ['GET'], handler: (request, response) => accountData.export(request, response) }],
  ['/api/mentorship', { methods: ['GET', 'POST'], handler: mentorship.handler }],
  ['/api/ledger-bot', { methods: ['GET', 'PUT'], handler: createLedgerBotApi(pool, { authenticate: authenticateRequest }) }],
  ['/api/opening', { methods: ['GET'], handler: openingApi.opening }],
  ['/api/not-found', { methods: ['POST'], handler: openingApi.notFound }],
  ['/api/broker-csv', { methods: ['POST'], handler: createBrokerCsvHandler(pool,authenticateRequest) }],
  ['/api/metatrader', { methods: ['GET', 'POST'], handler: metatrader.handler }],
  ['/api/metatrader/ingest', { methods: ['POST'], handler: metatrader.ingest }],
  ['/api/metatrader/pair', { methods: ['POST'], handler: metatrader.pair }],
  ['/api/mentor-tools', { methods: ['GET', 'POST'], handler: mentorTools.handler }],
  ['/api/newsletter', { methods: ['POST'], handler: turnstile.gate(newsletter.subscribe) }],
  ['/api/newsletter/confirm', { methods: ['POST'], handler: newsletter.confirm }],
  ['/api/newsletter/manage', { methods: ['GET', 'POST'], handler: newsletter.manage }],
  ['/api/newsletter/unsubscribe', { methods: ['POST'], handler: newsletter.oneClickUnsubscribe }],
  ['/api/newsletter/me', { methods: ['GET', 'POST'], handler: newsletter.me }],
  ['/api/newsletter/issues', { methods: ['GET'], handler: newsletter.issues }],
  ['/api/newsletter/events', { methods: ['POST'], handler: newsletter.events }],
  ['/api/newsletter-admin', { methods: ['GET', 'POST'], handler: newsletter.admin }],
  ['/api/support', { methods: ['POST'], handler: turnstile.gate(tickets.create) }],
  ['/api/notifications', { methods: ['GET', 'POST'], handler: notifications.main }],
  ['/api/notification-settings', { methods: ['GET', 'PUT'], handler: notificationSettings.main }],
  ['/api/notification-settings/push', { methods: ['POST', 'DELETE'], handler: notificationSettings.push }],
  ['/api/notifications/count', { methods: ['GET'], handler: notifications.count }],
  ['/api/notifications/stream', { methods: ['GET'], handler: notifications.stream }],
  ['/api/tickets', { methods: ['GET', 'POST'], handler: tickets.mine }],
  ['/api/ticket-admin', { methods: ['GET', 'POST'], handler: tickets.admin }],
  ['/api/chat', { methods: ['GET', 'POST'], handler: chat.handler }],
  ['/api/chat-admin', { methods: ['GET', 'POST'], handler: chat.admin }],
  ['/api/sessions', { methods: ['GET', 'POST'], handler: devices.handler }],
  ['/api/passkeys', { methods: ['GET'], handler: passkeys.list }],
  ['/api/passkeys/available', { methods: ['GET'], handler: passkeys.available }],
  ['/api/passkeys/register/options', { methods: ['POST'], handler: passkeys.registerOptions }],
  ['/api/passkeys/register/verify', { methods: ['POST'], handler: passkeys.registerVerify }],
  ['/api/passkeys/remove', { methods: ['POST'], handler: passkeys.remove }],
  ['/api/passkeys/login/options', { methods: ['POST'], handler: passkeys.loginOptions }],
  ['/api/passkeys/login/verify', { methods: ['POST'], handler: passkeys.loginVerify }],
  ['/api/ticket-files', { methods: ['GET', 'POST'], handler: tickets.files }],
  ['/api/onboarding', { methods: ['GET', 'PUT'], handler: createOnboardingHandler(pool, authenticateRequest) }],
  ['/api/dashboard', { methods: ['GET'], handler: createDashboardHandler(pool, authenticateRequest, {
    notifyLossLimit: (uid, day) => notify(pool, uid, 'loss_limit', {
      title: 'Check your daily loss limit', body: 'Your recorded activity is close to or at your daily limit. Review your risk settings.',
      target: '/dashboard', dedupe: 'loss-warning:' + day,
    }),
  }) }],
  ['/api/two-step-welcome', { methods: ['POST'], handler: createTwoStepWelcomeHandler(pool, authenticateRequest) }],
  ['/api/dashboard-tour', { methods: ['POST'], handler: createDashboardTourHandler(pool, authenticateRequest) }],
  ['/api/workspace-tour', { methods: ['POST'], handler: createWorkspaceTourHandler(pool, authenticateRequest, eligibleReviewer) }],
  ['/api/clock', { methods: ['GET', 'PUT'], handler: createClockApi(pool, authenticateRequest) }],
  ['/api/dashboard-layout', { methods: ['GET', 'PUT'], handler: createLayoutApi(pool, authenticateRequest) }],
  ['/api/plan', { methods: ['GET', 'PUT'], handler: createPlanHandler(pool, authenticateRequest) }],
  ['/api/workspace', { methods: ['GET', 'POST'], handler: workspace.workspace }],
  ['/api/portfolio/public', { methods: ['GET'], handler: workspace.publicPortfolio }],
  ['/api/calendar', { methods: ['GET'], handler: calendar.calendar }],
  ['/api/calendar/month', { methods: ['GET'], handler: calendar.month }],
  ['/api/calendar/day', { methods: ['GET'], handler: calendar.day }],
  ['/api/trades', { methods: ['POST', 'DELETE'], handler: (request, response) =>
    (request.method === 'DELETE' ? streak.remove : saveTrade)(request, response) }],
  ['/api/streak', { methods: ['GET'], handler: streak.status }],
  ['/api/streak/rest-day', { methods: ['POST'], handler: streak.rest }],
  ['/api/streak/review', { methods: ['POST'], handler: streak.review }],
  ['/api/streak/journal', { methods: ['GET'], handler: streak.journal }],
  ['/api/streak/journal/note', { methods: ['POST'], handler: streak.journalNote }],
  ['/api/streak/journal/review', { methods: ['POST'], handler: streak.inboxReview }],
  ['/api/streak/journal/rules', { methods: ['POST'], handler: streak.journalRules }],
  ...['invite', 'accept', 'end'].map((action) => ['/api/streak/friends/' + action, { methods: ['POST'], handler: streak[action] }]),
  ['/api/streak/friends', { methods: ['GET'], handler: streak.friends }],
  ['/api/streak/friends/preview', { methods: ['GET'], handler: streak.invitePreview }],
  ['/api/streak/battles/respond', { methods: ['POST'], handler: streak.respondBattle }],
  ['/api/streak/friends/nudge', { methods: ['POST'], handler: streak.nudge }],
  ['/api/streak/battles/forfeit', { methods: ['POST'], handler: streak.forfeitBattle }],
  ['/api/streak/battles/cheer', { methods: ['POST'], handler: streak.cheerBattle }],
  ['/api/streak/battles/cancel', { methods: ['POST'], handler: streak.cancelBattle }],
  ['/api/streak/month', { methods: ['GET'], handler: streak.month }],
  ['/api/streak/social', { methods: ['GET'], handler: streak.social }],
  ['/api/streak/battles', { methods: ['GET', 'POST'], handler: (request, response) =>
    (request.method === 'GET' ? streak.battles : streak.challenge)(request, response) }],
  ['/api/profile-picture', {methods:['PUT'], handler:createProfilePictureHandler(pool,authenticateRequest)}],
  ['/api/streak/badges', { methods: ['GET','PUT'], handler: (req,res) => (req.method==='PUT'?streak.badgeVisibility:streak.badgeShelf)(req,res) }],
  ['/api/streak/badges/seen', { methods: ['POST'], handler: streak.badgesSeen }],
  ['/api/streak/share', { methods: ['GET', 'POST'], handler: (request, response) =>
    (request.method === 'GET' ? streak.shared : streak.share)(request, response) }],
  ['/api/streak/preferences', { methods: ['GET', 'PUT'], handler: (request, response) =>
    (request.method === 'GET' ? streak.preferences : streak.savePreferences)(request, response) }],
]);

const sharedStore = process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN;
const limiters = Object.fromEntries(Object.entries(LIMITS).map(([name, options]) => {
  const local = createRateLimiter(options);
  return [name, sharedStore
    ? createSharedLimiter({ url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN, ...options, fallback: local })
    : local];
}));
configureErrorReport();

const health = createHealthHandlers({
  query: () => pool.query('SELECT 1'),
  imageScreeningStatus: () => imageScreeningProbe.status(),
  onCheck: (result) => { analyticsHealth = result; },
});
routes.set(LIVE_PATH, { methods: ['GET'], handler: health.live });
routes.set(READY_PATH, { methods: ['GET'], handler: health.ready });
siteAnalytics.registerApiRoutes(routes.keys());

const server = createServer(async (request, response) => {
  const url = request.url ?? '/';
  const pathname = url.split('?', 1)[0];
  if (pathname.startsWith('/api/') && pathname !== LIVE_PATH && pathname !== READY_PATH &&
      pathname !== '/api/admin/analytics' && pathname !== '/api/analytics/page-view') {
    const started = performance.now();
    response.once('finish', () => {
      try { siteAnalytics.observeApi({ method: request.method, path: pathname, status: response.statusCode, latencyMs: performance.now() - started }); }
      catch { /* Telemetry must not interfere with serving requests. */ }
    });
  }
  const route = routes.get(pathname);
  if (!route) {
    send(response, 404, { error: 'Route not found.' });
    return;
  }
  if (!route.methods.includes(request.method)) {
    response.setHeader('Allow', route.methods.join(', '));
    send(response, 405, { error: 'Method not available for this route.' });
    return;
  }
  if (pathname !== LIVE_PATH) {
    const cls = limitClassFor(pathname, request.method, url.slice(pathname.length));
    const verdict = await limiters[cls](cls + ':' + pathname + ':' + clientAddress(request));
    if (!verdict.allowed) {
      response.setHeader('Retry-After', String(verdict.retryAfter));
      send(response, 429, { error: 'Too many requests. Try again in ' + verdict.retryAfter + ' seconds.' });
      return;
    }
  }
  if (!(await appCheckGate(request, response, pathname))) return;
  void safely(route.handler)(request, response);
});
// Slow or half-open connections must not pile up.
server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.keepAliveTimeout = 5_000;

const port = Number(process.env.PORT ?? 8787);
// Render must not route a new production instance that cannot reach Postgres.
// Check once before listening, not once per recurring platform probe.
if (process.env.NODE_ENV === 'production' && (await health.checkDatabase()).database !== 'ok') {
  console.error('Database startup check failed.');
  await pool.end();
  process.exit(1);
}
server.listen(port, process.env.HOST ?? '127.0.0.1', () => {
  console.log('Ledgerline account API listening on port ' + port);
  void imageScreeningProbe.check();
});

if (process.env.STREAK_NEON_SCHEDULE !== 'true') {
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try { await mentorTools.sweep(); } catch { console.error('Mentor tools maintenance failed.'); }
    try { await billingApiHandlers.sweep(); } catch { console.error('Billing maintenance failed.'); }
    try { await rewards.sweep(); } catch { console.error('Rewards maintenance failed.'); }
    try { await mentorship.sweep(); } catch { console.error('Mentorship maintenance failed.'); }
    try { await newsletter.sendDueIssues(); } catch { console.error('Newsletter sending failed.'); }
    try { await sendEventReminders(pool, eventNotify); } catch { console.error('Event reminders could not be sent.'); }
    try { await runStreakMaintenance(pool); }
    catch (error) { console.error('Streak maintenance failed (' + (error.code ?? 'unknown') + ').'); }
    finally { running = false; }
  }, 5 * 60_000).unref();
}

// Notification delivery uses the Node service's mail and push providers even when
// Neon handles streak recomputation. The hosted streak Function never sends mail.
{
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try { await runNotificationReminders(pool); }
    catch { console.error('Scheduled journal notifications failed.'); }
    try { await flushPending(pool); }
    catch { console.error('Held notifications could not be sent.'); }
    finally { running = false; }
  }, 5 * 60_000).unref();
}

// A background failure should be logged, not take the whole API down with a raw stack trace.
process.on('unhandledRejection', (reason) => { reportError(reason, 'rejection'); console.error('An unhandled promise rejection occurred (' + (reason?.code ?? reason?.name ?? 'unknown') + ').'); });
process.on('uncaughtException', (error) => {
  reportError(error, 'exception');
  console.error('An uncaught exception occurred (' + (error?.code ?? error?.name ?? 'unknown') + '). Shutting down.');
  shutdown(1);
});

// Finish in-flight requests and release database connections on deploy or restart.
let closing = false;
function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  setTimeout(() => process.exit(code || 1), 10_000).unref();
  server.close(() => pool.end().finally(() => process.exit(code)));
}
process.on('SIGTERM', () => shutdown(0));
process.on('SIGINT', () => shutdown(0));
