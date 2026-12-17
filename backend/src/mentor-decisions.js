// Shared by the dashboard's cheap existence check and the locked claim. Only a
// new decision by a reviewer queues a notice; old approvals are never replayed.
export const mentorDecisionQueued = alias => `
 ${alias}.status IN ('approved','rejected','needs_info')
 AND (SELECT e.action FROM mentor_review_events e
      WHERE e.verification_id=${alias}.id AND e.action IN ('decision_ready','decision_seen')
      ORDER BY e.id DESC LIMIT 1)='decision_ready'
`;

export async function claimMentorDecision(db, uid) {
 // Lock, then read the marker in a separate statement so a second tab waiting
 // on this transaction observes its committed decision_seen marker.
 const {rows:[row]}=await db.query(
  "SELECT id,status,reviewer_note FROM mentor_verifications WHERE user_id=$1 AND status IN ('approved','rejected','needs_info') FOR UPDATE",
  [uid],
 );
 if(!row)return null;
 const {rows:[latest]}=await db.query(
  "SELECT action FROM mentor_review_events WHERE verification_id=$1 AND action IN ('decision_ready','decision_seen') ORDER BY id DESC LIMIT 1",
  [row.id],
 );
 if(latest?.action!=='decision_ready')return null;
 await db.query("INSERT INTO mentor_review_events(verification_id,actor_id,action) VALUES($1,$2,'decision_seen')",[row.id,uid]);
 return row;
}
