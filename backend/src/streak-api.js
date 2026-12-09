import { countedTrade } from './trade-count-scope.js';
import { readJson, send } from './http.js';
import { localDay } from './streak-logic.js';
import { pairStats } from './streak-social.js';
import { creditDailyQuest, MONTHLY_QUEST_BADGE, MONTHLY_QUEST_POINTS_TARGET, monthlyQuest } from './monthly-quest.js';
import { preferredExchanges, StreakError } from './streak-store.js';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const numericId = /^[1-9][0-9]{0,17}$/;

export function createStreakApi(pool, authenticate, store, { remindersAvailable = true, notify = async () => null } = {}) {
  const nameOf = async (uid) => (await pool.query("SELECT coalesce(nullif(display_name,''),'A Ledgerline member') AS n FROM user_profile WHERE user_id=$1", [uid])).rows[0]?.n ?? 'A Ledgerline member';
  const tell = (uid, title, body, key, actor = null) => notify(uid, 'community', { title, body, target: '/friends', dedupe: key, actor }).catch(() => null);
  const endpoint = (action, json = false) => async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    try {
      const body = json ? await readJson(request, 4096) : {};
      if (json && (body.error || !body.data || typeof body.data !== 'object' || Array.isArray(body.data))) {
        throw new StreakError(body.error ?? 400, 'Enter valid details.');
      }
      send(response, 200, await action(claims, body.data ?? {}, new URL(request.url, 'http://localhost').searchParams));
    } catch (error) {
      if (error instanceof StreakError) return send(response, error.status, { error: error.message });
      console.error('Streak request failed (' + (error.code ?? 'unknown') + ').');
      send(response, 503, { error: 'The streak is temporarily unavailable.' });
    }
  };
  const { recomputeStreak } = store;
  const mutate = async (uid, action, options) => (await recomputeStreak(uid, action, options)).streak;
  const trackDailyQuest = {trackDailyQuest:true};
  const requiredId = (value) => {
    if (typeof value !== 'string' || !numericId.test(value)) throw new StreakError(400, 'Choose a valid entry.');
    return value;
  };

  async function friendStatus(uid, id, accept) {
    const { rows: [changed] } = await pool.query(`
      UPDATE streak_friends SET status=$3 WHERE id=$2 AND (
        ($3='active' AND friend_user_id=$1 AND status='pending') OR
        ($3='ended' AND $1 IN (user_id,friend_user_id) AND status<>'ended')
      ) RETURNING user_id
    `, [uid, requiredId(id), accept ? 'active' : 'ended']);
    if (!changed) throw new StreakError(404, 'This invitation or friendship is unavailable.');
    if (accept) await tell(changed.user_id, (await nameOf(uid)) + ' accepted your invite', 'You are now streaking together.', 'friend-accepted:' + id, uid);
    else await pool.query(`UPDATE streak_battles SET status='ended' WHERE status IN ('pending','active') AND ((challenger_id=$1 AND opponent_id=(SELECT CASE WHEN user_id=$1 THEN friend_user_id ELSE user_id END FROM streak_friends WHERE id=$2)) OR (opponent_id=$1 AND challenger_id=(SELECT CASE WHEN user_id=$1 THEN friend_user_id ELSE user_id END FROM streak_friends WHERE id=$2)))`, [uid, id]);
    return { ok: true };
  }

  return {
    status: endpoint(async ({ uid }) => (await recomputeStreak(uid)).streak),
    rest: endpoint(({ uid }, { note }) => {
      if (note !== undefined && (typeof note !== 'string' || note.length > 1000)) {
        throw new StreakError(400, 'Keep the rest-day note under 1,000 characters.');
      }
      return mutate(uid, (db, profile, now) => db.query(`
        INSERT INTO journal_entries (user_id, date, note, is_rest_day) VALUES ($1,$2,$3,true)
        ON CONFLICT (user_id,date) WHERE is_rest_day DO UPDATE SET note=CASE
          WHEN $3='' THEN journal_entries.note ELSE excluded.note END
      `, [uid, localDay(now, profile.timezone), note?.trim() ?? '']));
    }, true),
    review: endpoint(({ uid }, { tradeId }) => mutate(uid, async (db, profile, now) => {
      const { rowCount } = await db.query(`
        UPDATE trades SET reviewed_at=coalesce(reviewed_at,$3) WHERE user_id=$1 AND id=$2
      `, [uid, requiredId(tradeId), now]);
      if (!rowCount) throw new StreakError(404, 'Trade unavailable.');
    },trackDailyQuest), true),
    remove: endpoint(({ uid }, body, query) => mutate(uid, async (db) => {
      const { rowCount } = await db.query('DELETE FROM trades WHERE user_id=$1 AND id=$2', [uid, requiredId(query.get('tradeId'))]);
      if (!rowCount) throw new StreakError(404, 'Trade unavailable.');
    })),
    journal: endpoint(async ({ uid }, body, query) => {
      const before = query.get('before');
      if (before !== null) requiredId(before);
      const selection = query.get('tradeId');
      if (selection !== null) requiredId(selection);
      const columns = `
        SELECT t.id::text, t.symbol, t.market, t.side, t.setup, t.opened_at AS "openedAt", t.closed_at AS "closedAt", t.reviewed_at IS NOT NULL AS reviewed,
          t.r_multiple::float AS result, t.stop::float,t.target::float,t.entry::float,t.exit::float,t.qty::float,
          (to_jsonb(t)->'broker_details') AS "brokerDetails", (to_jsonb(t)->'manual_cash') AS "manualCash",
          (to_jsonb(t)->>'calendar_duplicate_of') AS "duplicateOf",
          (SELECT mood FROM journal_entries WHERE user_id=$1 AND trade_id=t.id AND mood IS NOT NULL
             ORDER BY (tags @> ARRAY['review']::text[]) DESC,id DESC LIMIT 1) AS mood,
          coalesce((SELECT note FROM journal_entries WHERE user_id=$1 AND trade_id=t.id AND tags @> ARRAY['review']::text[]),'') AS note,
          coalesce((SELECT json_agg(json_build_object('text',r.text,'kept',c.kept) ORDER BY r.position)
            FROM trade_checks c JOIN rules r ON r.user_id=c.user_id AND r.id=c.rule_id WHERE c.user_id=$1 AND c.trade_id=t.id),'[]') AS checks
        FROM trades t WHERE t.user_id=$1
      `;
      const { rows } = await pool.query(columns + 'AND '+countedTrade+' AND ($2::bigint IS NULL OR t.id < $2) ORDER BY t.id DESC LIMIT 21', [uid, before]);
      const { rows: restDays } = before ? { rows: [] } : await pool.query(`
        SELECT date::text AS day, note FROM journal_entries
        WHERE user_id=$1 AND is_rest_day ORDER BY date DESC LIMIT 20
      `, [uid]);
      const trades = rows.slice(0,20);
      if (selection && !before && !trades.some(({id})=>id===selection)) {
        const { rows: [trade] } = await pool.query(columns + 'AND t.id=$2', [uid, selection]);
        if (trade) trades.push(trade);
      }
      return { trades, next: rows.length === 21 ? rows[19].id : null, restDays };
    }),
    journalNote: endpoint(async ({uid}, {tradeId,note}) => {
      if (typeof note !== 'string' || note.length>1000) throw new StreakError(400,'Keep the review note under 1,000 characters.');
      // Writing a review note is journaling the trade, so it counts for the streak.
      const { result, streak } = await recomputeStreak(uid, async (db, profile, now) => {
        const id = requiredId(tradeId), text = note.trim();
        const { rows: [prior] } = await db.query(`SELECT note FROM journal_entries
          WHERE user_id=$1 AND trade_id=$2 AND tags @> ARRAY['review']::text[]`, [uid,id]);
        const { rows } = await db.query(`INSERT INTO journal_entries (user_id,trade_id,date,note,tags)
          SELECT user_id,id,(opened_at AT TIME ZONE $4)::date,$3,ARRAY['review'] FROM trades WHERE user_id=$1 AND id=$2
          ON CONFLICT (user_id,trade_id) WHERE tags @> ARRAY['review']::text[] DO UPDATE SET note=excluded.note RETURNING note`,
        [uid,id,text,profile.timezone]);
        if (!rows.length) throw new StreakError(404,'Trade unavailable.');
        if (text) {
          await db.query('UPDATE trades SET reviewed_at=coalesce(reviewed_at,$3) WHERE user_id=$1 AND id=$2',[uid,id,now]);
          if (text !== prior?.note) await creditDailyQuest(db,uid,localDay(now,profile.timezone),'note',id);
        }
        return rows[0];
      },trackDailyQuest);
      return { ...result, streak };
    },true),
    journalRules: endpoint(({uid},{tradeId,rules}) => {
      const entries = rules && typeof rules === 'object' && !Array.isArray(rules) ? Object.entries(rules) : [];
      if (!entries.length || entries.length > 30 || entries.some(([id,kept]) => !numericId.test(id) || typeof kept !== 'boolean')) {
        throw new StreakError(400,'Choose which rules you kept.');
      }
      return mutate(uid,async (db,profile,now)=>{
        const id=requiredId(tradeId);
        const {rowCount}=await db.query('SELECT 1 FROM trades WHERE user_id=$1 AND id=$2',[uid,id]);
        if(!rowCount)throw new StreakError(404,'Trade unavailable.');
        let changed = false;
        for(const [ruleId,kept] of entries){
          const saved = await db.query(`INSERT INTO trade_checks(user_id,trade_id,rule_id,kept)
            SELECT $1,$2,r.id,$4 FROM rules r WHERE r.user_id=$1 AND r.id=$3
            ON CONFLICT (user_id,trade_id,rule_id) DO UPDATE SET kept=excluded.kept
              WHERE trade_checks.kept IS DISTINCT FROM excluded.kept`,[uid,id,ruleId,kept]);
          if(saved.rowCount) changed = true;
        }
        if(changed) await creditDailyQuest(db,uid,localDay(now,profile.timezone),'ruleChecks',id);
      },trackDailyQuest);
    },true),
    inboxReview: endpoint(({uid},{tradeId,setup,mood}) => {
      if ((setup !== undefined && (typeof setup !== 'string' || setup.length > 100)) ||
        (mood !== undefined && !['Calm','Rushed','Fearful','Confident'].includes(mood))) {
        throw new StreakError(400,'Choose valid review details.');
      }
      return mutate(uid,async (db,profile,now)=>{
        const id=requiredId(tradeId);
        const {rowCount}=await db.query(`UPDATE trades SET reviewed_at=coalesce(reviewed_at,$3),setup=coalesce($4,setup)
          WHERE user_id=$1 AND id=$2`,[uid,id,now,setup?.trim() || null]);
        if(!rowCount)throw new StreakError(404,'Trade unavailable.');
        if(mood){
          const saved = await db.query(`INSERT INTO journal_entries (user_id,trade_id,date,note,mood,tags)
            SELECT user_id,id,(opened_at AT TIME ZONE $3)::date,'',$4,ARRAY['review'] FROM trades WHERE user_id=$1 AND id=$2
            ON CONFLICT (user_id,trade_id) WHERE tags @> ARRAY['review']::text[] DO UPDATE SET mood=excluded.mood
              WHERE journal_entries.mood IS DISTINCT FROM excluded.mood`, [uid,id,profile.timezone,mood]);
          if(saved.rowCount) await creditDailyQuest(db,uid,localDay(now,profile.timezone),'mood',id);
        }
      },trackDailyQuest);
    },true),
    friends: endpoint(async ({ uid }, body, query) => {
      const view = query.get('view');
      if (view === 'quest') {
        const { rows: [profile] } = await pool.query('SELECT timezone FROM user_profile WHERE user_id=$1', [uid]);
        const timezone = profile?.timezone ?? 'UTC';
        return { month: await monthlyQuest(pool, uid, localDay(new Date(), timezone), timezone) };
      }
      const { rows } = await pool.query(`
        SELECT f.id::text, f.status, f.user_id=$1 AS outgoing, p.user_id AS other, p.display_name AS name, encode(p.profile_picture,'base64') AS avatar,
          CASE WHEN f.status='active' THEN coalesce(s.current,0) END AS current
        FROM streak_friends f JOIN user_profile p ON p.user_id=CASE WHEN f.user_id=$1 THEN f.friend_user_id ELSE f.user_id END
        LEFT JOIN streak_state s ON s.user_id=p.user_id
        WHERE $1 IN (f.user_id,f.friend_user_id) AND f.status<>'ended' ORDER BY f.id DESC
      `, [uid]);
      const { rows: [me] } = await pool.query("SELECT timezone, coalesce(nullif(display_name,''),'You') AS name, encode(profile_picture,'base64') AS avatar FROM user_profile WHERE user_id=$1", [uid]);
      const today = localDay(new Date(), me?.timezone ?? 'UTC');
      const active = rows.filter((r) => r.status === 'active');
      const { rows: days } = await pool.query(`SELECT user_id, day::text, kind FROM streak_days WHERE user_id = ANY($1::text[]) AND day >= $2::date - 400`, [[uid, ...active.map((r) => r.other)], today]);
      const { rows: nudges } = await pool.query('SELECT to_user FROM streak_nudges WHERE from_user=$1 AND day=$2', [uid, today]);
      const nudged = new Set(nudges.map((n) => n.to_user));
      const by = (id) => days.filter((d) => d.user_id === id);
      const friends = rows.map(({ other, ...row }) => {
        if (row.status !== 'active') return row;
        const stats = pairStats(by(uid), by(other), today);
        return { ...row, ...stats, nudged: nudged.has(other) };
      });
      const summary = { friends, me: { name: me?.name ?? 'You', avatar: me?.avatar ?? null }, today };
      if (view === 'social') return summary;
      // Preserve the combined response for older clients.
      return { ...summary, month: await monthlyQuest(pool, uid, today, me?.timezone ?? 'UTC') };
    }),
    nudge: endpoint(async ({ uid }, { id }) => {
      const { rows: [pair] } = await pool.query(`
        SELECT CASE WHEN user_id=$1 THEN friend_user_id ELSE user_id END AS other FROM streak_friends
        WHERE id=$2 AND $1 IN (user_id,friend_user_id) AND status='active'`, [uid, requiredId(id)]);
      if (!pair) throw new StreakError(404, 'Choose an active friend.');
      const { rows: [me] } = await pool.query('SELECT timezone FROM user_profile WHERE user_id=$1', [uid]);
      const { rows: [them] } = await pool.query('SELECT timezone FROM user_profile WHERE user_id=$1', [pair.other]);
      const today = localDay(new Date(), them?.timezone ?? me?.timezone ?? 'UTC');
      const { rows: [kept] } = await pool.query(`SELECT 1 FROM streak_days WHERE user_id=$1 AND day=$2 AND kind IN ('trade','review')`, [pair.other, today]);
      if (kept) throw new StreakError(409, 'They have already kept their rules today.');
      const { rowCount } = await pool.query('INSERT INTO streak_nudges(from_user,to_user,day) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [uid, pair.other, today]);
      if (!rowCount) throw new StreakError(409, 'You already nudged them today.');
      await tell(pair.other, (await nameOf(uid)) + ' sent you a nudge', 'Keep your rules today.', 'nudge:' + uid + ':' + today, uid);
      return { ok: true };
    }, true),
    forfeitBattle: endpoint(async ({ uid }, { id }) => {
      const { rows: [row] } = await pool.query(`
        UPDATE streak_battles SET status='completed', forfeited_by=$1,
          winner_id=CASE WHEN challenger_id=$1 THEN opponent_id ELSE challenger_id END
        WHERE id=$2 AND status='active' AND $1 IN (challenger_id,opponent_id)
        RETURNING challenger_id, opponent_id`, [uid, requiredId(id)]);
      if (!row) throw new StreakError(404, 'This battle is unavailable.');
      const other = row.challenger_id === uid ? row.opponent_id : row.challenger_id;
      await tell(other, (await nameOf(uid)) + ' ended the battle', 'You won this one. Good battle.', 'battle-forfeit:' + id, uid);
      return { ok: true };
    }, true),
    cheerBattle: endpoint(async ({ uid }, { id }) => {
      const { rows: [row] } = await pool.query(`
        SELECT CASE WHEN challenger_id=$1 THEN opponent_id ELSE challenger_id END AS other FROM streak_battles
        WHERE id=$2 AND status='active' AND $1 IN (challenger_id,opponent_id)`, [uid, requiredId(id)]);
      if (!row) throw new StreakError(404, 'This battle is unavailable.');
      const made = await tell(row.other, (await nameOf(uid)) + ' sent you a cheer', 'Keep your rules today.', 'cheer:' + id + ':' + uid + ':' + new Date().toISOString().slice(0, 10), uid);
      if (!made) throw new StreakError(409, 'You already sent a cheer today.');
      return { ok: true };
    }, true),
    invitePreview: async (request, response) => {
      const code = new URL(request.url, 'http://localhost').searchParams.get('code');
      if (!uuid.test(code ?? '')) return send(response, 404, { error: 'This invitation is unavailable.' });
      try {
        const { rows: [inviter] } = await pool.query(`
          SELECT display_name AS name FROM user_profile
          WHERE streak_invite_code=$1 AND onboarded_at IS NOT NULL
        `, [code]);
        if (!inviter) return send(response, 404, { error: 'This invitation is unavailable.' });
        return send(response, 200, { name: inviter.name || 'A Ledgerline member' });
      } catch {
        return send(response, 503, { error: 'The invitation could not load.' });
      }
    },
    invite: endpoint(async ({ uid }, { code }) => {
      if (typeof code !== 'string' || !uuid.test(code.trim())) throw new StreakError(400, 'Enter a valid friend code.');
      const { rows: [friend] } = await pool.query(`
        INSERT INTO streak_friends (user_id, friend_user_id, status)
        SELECT a.user_id, b.user_id, 'pending' FROM user_profile a CROSS JOIN user_profile b
        WHERE a.user_id=$1 AND b.streak_invite_code=$2 AND a.user_id<>b.user_id
          AND a.onboarded_at IS NOT NULL AND b.onboarded_at IS NOT NULL
        ON CONFLICT DO NOTHING RETURNING id::text, friend_user_id
      `, [uid, code.trim()]);
      if (!friend) throw new StreakError(409, 'Friend not found, already invited, or already connected.');
      await tell(friend.friend_user_id, (await nameOf(uid)) + ' invited you to streak together', 'Open Friends to accept or decline.', 'friend-invite:' + friend.id, uid);
      return { ok: true, id: friend.id };
    }, true),
    accept: endpoint(({ uid }, { id }) => friendStatus(uid, id, true), true),
    end: endpoint(({ uid }, { id }) => friendStatus(uid, id, false), true),
    battles: endpoint(async ({ uid }) => ({ battles: await store.listBattles(uid) })),
    challenge: endpoint(async ({ uid }, { friendId, lengthDays }) => {
      if (![3, 7, 14].includes(lengthDays)) throw new StreakError(400, 'Choose a 3, 7, or 14 day battle.');
      const { rows: [made] } = await pool.query(`
        WITH friends AS (
          SELECT CASE WHEN user_id=$1 THEN friend_user_id ELSE user_id END AS opponent
          FROM streak_friends WHERE id=$2 AND $1 IN (user_id,friend_user_id) AND status='active'
        )
        INSERT INTO streak_battles (challenger_id,opponent_id,length_days,started_on,status)
        SELECT $1, friends.opponent, $3, (now() AT TIME ZONE p.timezone)::date, 'pending'
        FROM friends CROSS JOIN user_profile p WHERE p.user_id=$1 ON CONFLICT DO NOTHING RETURNING id::text, opponent_id
      `, [uid, requiredId(friendId), lengthDays]);
      if (!made) throw new StreakError(409, 'Choose an active friend you have no ongoing battle with.');
      await tell(made.opponent_id, (await nameOf(uid)) + ' challenged you to a ' + lengthDays + '-day streak battle', 'Open Friends to accept or decline.', 'battle:' + made.id, uid);
      return { ok: true, id: made.id };
    }, true),
    respondBattle: endpoint(async ({ uid }, { id, accept }) => {
      if (typeof accept !== 'boolean') throw new StreakError(400, 'Choose accept or decline.');
      const { rows: [row] } = await pool.query(`
        UPDATE streak_battles b SET status=$3, started_on=(now() AT TIME ZONE p.timezone)::date
        FROM user_profile p WHERE p.user_id=$1 AND b.id=$2 AND b.opponent_id=$1 AND b.status='pending'
        RETURNING b.challenger_id, b.length_days
      `, [uid, requiredId(id), accept ? 'active' : 'declined']);
      if (!row) throw new StreakError(404, 'This challenge is unavailable.');
      if (accept) await tell(row.challenger_id, (await nameOf(uid)) + ' accepted your battle', 'The ' + row.length_days + '-day battle has started.', 'battle-accepted:' + id, uid);
      return { ok: true };
    }, true),
    cancelBattle: endpoint(async ({ uid }, { id }) => {
      const { rowCount } = await pool.query(`UPDATE streak_battles SET status='ended' WHERE id=$2 AND challenger_id=$1 AND status='pending'`, [uid, requiredId(id)]);
      if (!rowCount) throw new StreakError(404, 'This challenge is unavailable.');
      return { ok: true };
    }, true),
    social: endpoint(async ({ uid }) => {
      const { rows: [n] } = await pool.query(`SELECT
        (SELECT count(*)::int FROM streak_friends WHERE friend_user_id=$1 AND status='pending') AS invites,
        (SELECT count(*)::int FROM streak_battles WHERE opponent_id=$1 AND status='pending') AS challenges`, [uid]);
      return { invites: n.invites, challenges: n.challenges, pending: n.invites + n.challenges };
    }),
    month: endpoint(async ({ uid }, body, query) => {
      const month = query.get('month') ?? '';
      if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) throw new StreakError(400, 'Choose a month.');
      const { rows } = await pool.query(`SELECT to_char(day,'YYYY-MM-DD') AS day, kind FROM streak_days
        WHERE user_id=$1 AND day >= ($2||'-01')::date AND day < (($2||'-01')::date + interval '1 month') ORDER BY day`, [uid, month]);
      return { month, days: rows };
    }),
    badgeShelf: endpoint(async ({uid}) => {
      const {streak} = await recomputeStreak(uid);
      const month = await monthlyQuest(pool, uid, streak.today, streak.timezone);
      const { rows: items } = await pool.query(`
        SELECT c.key,c.category,c.name,c.description,c.steps,c.target,c.unit,c.icon_path AS "iconPath",
          e.earned_at AS "earnedAt",coalesce(e.portfolio_visible,false) AS shared,
          CASE c.key
            WHEN 'streak-7' THEN s.best WHEN 'streak-14' THEN s.best WHEN 'streak-30' THEN s.best
            WHEN 'streak-60' THEN s.best WHEN 'streak-100' THEN s.best
            WHEN 'nine-clean-days' THEN $2::int WHEN 'process-cup' THEN $2::int
            WHEN 'monthly-quest' THEN $3::int
            ELSE NULL
          END AS progress
        FROM badge_catalog c JOIN streak_state s ON s.user_id=$1
        LEFT JOIN badges_earned e ON e.user_id=$1 AND e.badge_key=c.key
        WHERE c.category <> 'Community' OR c.key='monthly-quest' OR e.earned_at IS NOT NULL
          OR EXISTS(SELECT 1 FROM club_members WHERE user_id=$1)
          OR EXISTS(SELECT 1 FROM space_members WHERE user_id=$1)
          OR EXISTS(SELECT 1 FROM streak_friends WHERE $1 IN(user_id,friend_user_id) AND status='active')
        ORDER BY c.position
      `,[uid,streak.perfectBest,month.points]);
      const steps = [
        'Complete any of the three journal quests assigned that day. Each completed quest earns 1 point.',
        'Quests rotate at midnight in your journal time zone, whether or not you finish them. Earn ' + MONTHLY_QUEST_POINTS_TARGET + ' points in one month.',
      ];
      return {items:items.map(item=>item.key===MONTHLY_QUEST_BADGE ? {
        ...item, description: 'Earn ' + MONTHLY_QUEST_POINTS_TARGET + ' points from daily quests in one month to unlock that month’s badge.',
        steps, target: MONTHLY_QUEST_POINTS_TARGET, unit: 'points',
        questMonth: month.label, earnedThisMonth: month.badgeEarned, earnedMonths: month.earnedMonths,
        progress: Math.min(item.progress, MONTHLY_QUEST_POINTS_TARGET),
      } : item)};
    }),
    badgeVisibility: endpoint(async ({uid},{key,shared}) => {
      if(typeof key!=='string'||typeof shared!=='boolean')throw new StreakError(400,'Choose a badge and visibility.');
      const {rowCount}=await pool.query(
        'UPDATE badges_earned SET portfolio_visible=$3 WHERE user_id=$1 AND badge_key=$2', [uid,key,shared]);
      if(!rowCount)throw new StreakError(404,'Earn this badge before sharing it.');
      return {shared};
    },true),
    badgesSeen: endpoint(async ({ uid }, { key }) => {
      if (typeof key !== 'string' || key.length > 40) throw new StreakError(400, 'Badge unavailable.');
      await pool.query('UPDATE badges_earned SET seen_at=coalesce(seen_at,now()) WHERE user_id=$1 AND badge_key=$2', [uid, key]);
      return { ok: true };
    }, true),
    share: endpoint(async ({ uid }, { theme }) => {
      if (!['ivory', 'indigo', 'night'].includes(theme)) throw new StreakError(400, 'Choose a share card theme.');
      const { streak: { current, best, level, week } } = await recomputeStreak(uid);
      const snapshot = { current, best, level, week, theme };
      const { rows: [row] } = await pool.query(`
        INSERT INTO streak_shares (user_id,snapshot) VALUES ($1,$2)
        ON CONFLICT (user_id,snapshot) DO UPDATE SET snapshot=excluded.snapshot
        RETURNING id AS token
      `, [uid, snapshot]);
      return row;
    }, true),
    shared: async (request, response) => {
      const token = new URL(request.url, 'http://localhost').searchParams.get('token');
      if (!uuid.test(token ?? '')) return send(response, 404, { error: 'This streak link is unavailable.' });
      try {
        const { rows: [entry] } = await pool.query('SELECT snapshot FROM streak_shares WHERE id=$1', [token]);
        if (!entry) return send(response, 404, { error: 'This streak link is unavailable.' });
        send(response, 200, entry.snapshot);
      } catch {
        send(response, 503, { error: 'This streak link could not load.' });
      }
    },
    preferences: endpoint(async ({ uid }) => {
      const { rows: [row] } = await pool.query(`
        SELECT timezone, markets, streak_exchanges AS exchanges, to_char(streak_reminder_time,'HH24:MI') AS "reminderTime"
        FROM user_profile WHERE user_id=$1 AND onboarded_at IS NOT NULL
      `, [uid]);
      if (!row) throw new StreakError(409, 'Finish onboarding first.');
      return { timezone: row.timezone, exchanges: preferredExchanges(row), reminderTime: row.reminderTime, remindersAvailable };
    }),
    savePreferences: endpoint(({ uid, email, email_verified }, { timezone, exchanges, reminderTime }) => {
      if (typeof timezone !== 'string' || timezone.length > 80 || !Array.isArray(exchanges) ||
        exchanges.length > 2 || exchanges.some((name) => !['NSE', 'BSE'].includes(name)) ||
        !(reminderTime === null || (typeof reminderTime === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(reminderTime)))) {
        throw new StreakError(400, 'Check your timezone, exchanges, and reminder time.');
      }
      if (reminderTime && !remindersAvailable) throw new StreakError(409, 'Journal reminders are unavailable.');
      return mutate(uid, async (db, profile) => {
        const { rowCount } = await db.query('SELECT 1 FROM pg_timezone_names WHERE name=$1', [timezone]);
        try { localDay(new Date(), timezone); }
        catch { throw new StreakError(400, 'Choose a valid IANA timezone.'); }
        if (!rowCount || (timezone !== 'UTC' && !timezone.includes('/'))) throw new StreakError(400, 'Choose a valid IANA timezone.');
        profile.timezone = timezone;
        profile.exchanges = [...new Set(exchanges)];
        await db.query(`
          UPDATE user_profile SET timezone=$2, streak_exchanges=$3, streak_reminder_time=$4, streak_reminder_email=$5 WHERE user_id=$1
        `, [uid, timezone, profile.exchanges, reminderTime, reminderTime && email_verified === true ? email : null]);
        if (reminderTime && email_verified === true && email) await db.query(
          `INSERT INTO notification_settings(user_id,email) VALUES($1,$2)
           ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,updated_at=now()
           WHERE notification_settings.email IS DISTINCT FROM excluded.email`, [uid,String(email).slice(0,254)]);
      });
    }, true),
  };
}
