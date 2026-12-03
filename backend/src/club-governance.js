// Authorization for club governance. Mutations run in the caller's transaction, after the club row is locked.
export const clubPermissions = Object.freeze(['rules', 'requests', 'remove', 'ban']);
const allowed = new Set(clubPermissions);
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const isUuid = value => typeof value === 'string' && uuid.test(value);
const ownerPriority = 101;
const maxRoles = 20;

function requireField(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

export function clubGovernance(query) {
  let readiness;
  function ready() {
    readiness ??= query(`SELECT bool_and(coalesce(has_table_privilege(rel, permission),false)) AS enabled
      FROM (VALUES
        (to_regclass('club_governance_rules'),ARRAY['SELECT','INSERT','UPDATE']),
        (to_regclass('club_roles'),ARRAY['SELECT','INSERT','UPDATE','DELETE']),
        (to_regclass('club_member_roles'),ARRAY['SELECT','INSERT','UPDATE','DELETE']),
        (to_regclass('club_bans'),ARRAY['SELECT','INSERT','DELETE'])
      ) tables(rel,grants) CROSS JOIN LATERAL unnest(grants) p(permission)`, [])
      .then(([row]) => row?.enabled === true);
    return readiness;
  }

  async function member(clubId, uid) {
    const [row] = await query(`SELECT coalesce(r.priority,0)::int AS priority, coalesce(r.permissions,'{}'::text[]) AS permissions
      FROM club_members m LEFT JOIN club_member_roles a USING (club_id,user_id)
      LEFT JOIN club_roles r ON r.club_id=a.club_id AND r.id=a.role_id
      WHERE m.club_id=$1 AND m.user_id=$2`, [clubId, uid]);
    return row;
  }

  async function capability(uid, clubId, ownerId) {
    const row = await member(clubId, uid);
    if (!row) return null;
    return uid === ownerId ? { priority: ownerPriority, permissions: clubPermissions } : row;
  }

  async function can(uid, clubId, perm, ownerId) {
    if (!allowed.has(perm) || !await ready()) return false;
    return (await capability(uid, clubId, ownerId))?.permissions.includes(perm) ?? false;
  }

  async function banned(clubId, uid) {
    if (!await ready()) return false;
    const [row] = await query('SELECT 1 FROM club_bans WHERE club_id=$1 AND user_id=$2', [clubId, uid]);
    return Boolean(row);
  }

  async function snapshot(uid) {
    if (!await ready()) return { governanceEnabled: false, governance: {}, rosterRoles: [] };

    const clubs = await query(`SELECT c.id::text AS "clubId", c.owner_id=$1 AS owner,
      coalesce(g.rules,'{}'::text[]) AS rules, coalesce(r.permissions,'{}'::text[]) AS permissions,
      coalesce(r.priority,0)::int AS priority
      FROM club_members self JOIN clubs c ON c.id=self.club_id
      LEFT JOIN club_governance_rules g ON g.club_id=c.id
      LEFT JOIN club_member_roles a ON a.club_id=c.id AND a.user_id=self.user_id
      LEFT JOIN club_roles r ON r.club_id=a.club_id AND r.id=a.role_id WHERE self.user_id=$1`, [uid]);
    const governance = Object.fromEntries(clubs.map(c => {
      const permissions = c.owner ? [...clubPermissions] : c.permissions;
      return [c.clubId, { rules: c.rules, roles: [], permissions, viewerUid: uid, viewerPriority: c.owner ? ownerPriority : c.priority, ...(permissions.includes('ban') ? { bans: [] } : {}) }];
    }));
    if (!clubs.length) return { governanceEnabled: true, governance, rosterRoles: [] };

    const roleRows = await query(`SELECT r.club_id::text AS "clubId", r.id::text, r.name, r.priority, r.permissions
      FROM club_roles r JOIN club_members self ON self.club_id=r.club_id AND self.user_id=$1
      ORDER BY r.priority DESC, lower(r.name), r.id`, [uid]);
    for (const { clubId, ...row } of roleRows) governance[clubId]?.roles.push(row);
    const rosterRoles = await query(`SELECT m.club_id::text AS "clubId", m.user_id AS uid,
      CASE WHEN m.user_id=c.owner_id THEN NULL ELSE r.id::text END AS "roleId",
      CASE WHEN m.user_id=c.owner_id THEN 'Owner' ELSE coalesce(r.name,'Member') END AS "roleName",
      CASE WHEN m.user_id=c.owner_id THEN 101 ELSE coalesce(r.priority,0) END AS priority
      FROM club_members m JOIN clubs c ON c.id=m.club_id
      JOIN club_members self ON self.club_id=c.id AND self.user_id=$1
      LEFT JOIN club_member_roles a ON a.club_id=m.club_id AND a.user_id=m.user_id
      LEFT JOIN club_roles r ON r.club_id=a.club_id AND r.id=a.role_id
      ORDER BY priority DESC, m.joined_at, m.user_id`, [uid]);
    const bannedClubs = clubs.filter(c => governance[c.clubId].bans !== undefined).map(c => c.clubId);
    if (bannedClubs.length) {
      const rows = await query(`SELECT b.club_id::text AS "clubId", b.user_id AS uid, coalesce(nullif(p.display_name,''),'Member') AS name,
        c.owner_id=$1 OR coalesce(r.priority,0)>b.target_priority AS "canUnban"
        FROM club_bans b JOIN clubs c ON c.id=b.club_id
        JOIN club_members self ON self.club_id=c.id AND self.user_id=$1
        LEFT JOIN club_member_roles a ON a.club_id=c.id AND a.user_id=self.user_id
        LEFT JOIN club_roles r ON r.club_id=a.club_id AND r.id=a.role_id
        LEFT JOIN user_profile p ON p.user_id=b.user_id
        WHERE b.club_id=ANY($2::uuid[]) AND (c.owner_id=$1 OR 'ban'=ANY(r.permissions))
        ORDER BY lower(coalesce(p.display_name,'')), b.user_id`, [uid, bannedClubs]);
      for (const { clubId, ...row } of rows) governance[clubId]?.bans?.push(row);
    }
    return { governanceEnabled: true, governance, rosterRoles };
  }

  async function change(uid, input, ownerId) {
    requireField(await ready(), 'Club governance is not available yet.', 409);
    const clubId = input.id;
    requireField(isUuid(clubId), 'Choose a club.');
    const actor = await capability(uid, clubId, ownerId);
    requireField(actor, 'Join this club first.', 403);
    const owner = uid === ownerId;
    const allow = perm => requireField(actor.permissions.includes(perm), 'Your club role does not allow that action.', 403);
    const ownerOnly = () => requireField(owner, 'Only the club owner can manage roles.', 403);
    const safeTarget = () => {
      const target = input.member;
      requireField(typeof target === 'string' && target.length > 0 && target.length <= 128, 'Choose a member.');
      requireField(target !== ownerId, 'The club owner is protected.', 403);
      requireField(target !== uid, 'You cannot use this control on yourself.', 403);
      return target;
    };
    async function getRole(id) {
      requireField(isUuid(id), 'Choose a role.');
      const [role] = await query('SELECT id FROM club_roles WHERE club_id=$1 AND id=$2', [clubId, id]);
      requireField(role, 'That role does not belong to this club.', 404);
    }

    switch (input.action) {
      case 'rules': {
        allow('rules');
        requireField(Array.isArray(input.rules) && input.rules.length <= 20 &&
          input.rules.every(line => typeof line === 'string' && line.trim().length > 0 && line.length <= 300 && !line.includes('\0')),
        'Enter up to 20 non-empty rules of at most 300 characters each.');
        await query(`INSERT INTO club_governance_rules(club_id,rules) VALUES($1,$2)
          ON CONFLICT(club_id) DO UPDATE SET rules=excluded.rules`, [clubId, input.rules.map(line => line.trim())]);
        break;
      }
      case 'role_save': {
        ownerOnly();
        const name = typeof input.name === 'string' ? input.name.trim() : '';
        requireField(name.length >= 1 && name.length <= 32 && !/[\u0000-\u001f\u007f]/.test(name) &&
          !['owner','member'].includes(name.toLowerCase()), 'Enter a role name of up to 32 characters other than Owner or Member.');
        requireField(Number.isInteger(input.priority) && input.priority >= 1 && input.priority <= 100, 'Choose a role priority from 1 to 100.');
        requireField(Array.isArray(input.permissions) && input.permissions.length <= clubPermissions.length &&
          input.permissions.every(perm => allowed.has(perm)), 'Choose valid club permissions.');
        const permissions = [...new Set(input.permissions)];
        const roleId = input.roleId ?? null;
        if (roleId !== null) await getRole(roleId);
        else {
          const [row] = await query('SELECT count(*)::int AS n FROM club_roles WHERE club_id=$1', [clubId]);
          requireField(row.n < maxRoles, `Each club can have up to ${maxRoles} custom roles.`, 409);
        }
        const [duplicate] = await query(`SELECT id FROM club_roles WHERE club_id=$1 AND lower(name)=lower($2)
          AND id IS DISTINCT FROM $3::uuid`, [clubId, name, roleId]);
        requireField(!duplicate, 'That role name is already used in this club.', 409);
        if (roleId === null) await query('INSERT INTO club_roles(club_id,name,priority,permissions) VALUES($1,$2,$3,$4)', [clubId, name, input.priority, permissions]);
        else await query('UPDATE club_roles SET name=$3,priority=$4,permissions=$5 WHERE club_id=$1 AND id=$2', [clubId, roleId, name, input.priority, permissions]);
        break;
      }
      case 'role_delete':
        ownerOnly();
        await getRole(input.roleId);
        await query('DELETE FROM club_roles WHERE club_id=$1 AND id=$2', [clubId, input.roleId]);
        break;
      case 'role_assign': {
        ownerOnly();
        const target = safeTarget();
        requireField(await member(clubId, target), 'That person is not a member of this club.', 404);
        if (input.roleId === null) await query('DELETE FROM club_member_roles WHERE club_id=$1 AND user_id=$2', [clubId, target]);
        else {
          await getRole(input.roleId);
          await query(`INSERT INTO club_member_roles(club_id,user_id,role_id) VALUES($1,$2,$3)
            ON CONFLICT(user_id,club_id) DO UPDATE SET role_id=excluded.role_id`, [clubId, target, input.roleId]);
        }
        break;
      }
      case 'member_remove':
      case 'member_ban': {
        allow(input.action === 'member_ban' ? 'ban' : 'remove');
        const target = safeTarget();
        const targetRole = await member(clubId, target);
        requireField(targetRole, 'That person is not a member of this club.', 404);
        requireField(actor.priority > targetRole.priority, 'You can only moderate a member with a lower-priority role.', 403);
        if (input.action === 'member_ban')
          await query('INSERT INTO club_bans(club_id,user_id,target_priority) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [clubId, target, targetRole.priority]);
        await query('DELETE FROM club_requests WHERE club_id=$1 AND user_id=$2', [clubId, target]);
        await query('DELETE FROM club_members WHERE club_id=$1 AND user_id=$2', [clubId, target]);
        break;
      }
      case 'member_unban': {
        allow('ban');
        const target = safeTarget();
        const [ban] = await query('SELECT target_priority FROM club_bans WHERE club_id=$1 AND user_id=$2', [clubId, target]);
        requireField(ban, 'That person is not banned from this club.', 404);
        requireField(actor.priority > ban.target_priority, 'You can only unban a member with a lower-priority role.', 403);
        await query('DELETE FROM club_bans WHERE club_id=$1 AND user_id=$2', [clubId, target]);
        break;
      }
      default:
        requireField(false, 'Choose a club governance action.');
    }
  }

  return { ready, snapshot, banned, can, change };
}
